#!/usr/bin/env bash
# TransformBiz: puts the app live in your own Google Cloud with one command.
#
#   1. Open https://console.cloud.google.com, signed in with your Google Workspace account.
#   2. Open Cloud Shell (the >_ button at the top), upload this zip, then run:
#        unzip -o TransformBiz-*.zip && cd transformbiz && bash deploy.sh
#
# It creates (or reuses) a Google Cloud project, a BigQuery data set for your records, a service
# account that only reads and writes that data set, and a Cloud Run service that only people in your
# Workspace can open. At the end it prints your web address. Run it again any time to install an
# update: your records stay where they are.
#
# Optional settings:  PROJECT=my-project  REGION=asia-south1  SERVICE=transformbiz  bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"

REGION="${REGION:-asia-south1}"
SERVICE="${SERVICE:-transformbiz}"
DATASET="${DATASET:-transformbiz}"
step() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }
note() { printf '    %s\n' "$*"; }
die()  { printf '\n\033[31mStopped: %s\033[0m\n' "$*" >&2; printf 'Help: sudarshankarn.works@gmail.com or WhatsApp +91 87893 56816\n' >&2; exit 1; }
retry() { local n=0; until "$@"; do n=$((n+1)); [ "$n" -ge 6 ] && return 1; sleep $((n*5)); done; }

[ -f tb-config.json ] && [ -f server.mjs ] && [ -d public ] || die "Run this from the unzipped transformbiz folder."
command -v gcloud >/dev/null && command -v bq >/dev/null || die "Run this in Google Cloud Shell (it has gcloud and bq ready)."

# ---- Who is installing ------------------------------------------------------------------------
ACCOUNT="$(gcloud config get-value account 2>/dev/null || true)"
[ -n "$ACCOUNT" ] || die "You're not signed in. Run: gcloud auth login"
DOMAIN="${ACCOUNT#*@}"
case "$DOMAIN" in
  gmail.com|googlemail.com) die "You're signed in as $ACCOUNT. TransformBiz signs your team in with Google Workspace, so install it from your Workspace account (like you@yourcompany.com).";;
esac
step "Installing as $ACCOUNT. Everyone with a $DOMAIN Google account can reach the sign-in; you add your team inside the app."

# ---- Project ------------------------------------------------------------------------------------
PROJECT="${PROJECT:-$(gcloud config get-value project 2>/dev/null || true)}"
if [ -z "$PROJECT" ] || [ "$PROJECT" = "(unset)" ]; then
  PROJECT="transformbiz-$(LC_ALL=C tr -dc 'a-z0-9' </dev/urandom | head -c 6)"
  ORG_ID="$(gcloud organizations list --format='value(ID)' --limit=1 2>/dev/null || true)"
  step "Creating Google Cloud project $PROJECT"
  gcloud projects create "$PROJECT" --name="TransformBiz" ${ORG_ID:+--organization="$ORG_ID"} --quiet || die "Couldn't create a project. Ask your Google Workspace admin for the Project Creator role, or create one in the console and run: PROJECT=its-id bash deploy.sh"
else
  step "Using Google Cloud project $PROJECT"
fi
gcloud config set project "$PROJECT" --quiet >/dev/null
NUM="$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')" || die "Can't open project $PROJECT."

# ---- Billing: Google needs a billing account on the project, even when use stays in the free tier
if [ "$(gcloud billing projects describe "$PROJECT" --format='value(billingEnabled)' 2>/dev/null)" != "True" ]; then
  mapfile -t ACCS < <(gcloud billing accounts list --filter='open=true' --format='value(name)' 2>/dev/null)
  if [ "${#ACCS[@]}" -eq 0 ]; then
    die "Project $PROJECT has no billing account. Add one at https://console.cloud.google.com/billing (Google asks for it even though everyday use of TransformBiz stays within the free tier), then run deploy.sh again."
  elif [ "${#ACCS[@]}" -eq 1 ]; then ACC="${ACCS[0]}"
  else
    echo "Which billing account should this project use?"; gcloud billing accounts list --filter='open=true'
    read -rp "Billing account ID: " ACC
  fi
  step "Linking billing account ${ACC#billingAccounts/}"
  gcloud billing projects link "$PROJECT" --billing-account="${ACC#billingAccounts/}" --quiet >/dev/null || die "Couldn't link the billing account. You may need the Billing Account User role."
fi

# ---- Services -----------------------------------------------------------------------------------
step "Turning on Cloud Run, BigQuery and sign-in (takes a minute the first time)"
gcloud services enable run.googleapis.com bigquery.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com iap.googleapis.com compute.googleapis.com --quiet

# ---- Data set for your records ------------------------------------------------------------------
if ! bq --project_id="$PROJECT" show --dataset "$PROJECT:$DATASET" >/dev/null 2>&1; then
  step "Creating the BigQuery data set $DATASET in $REGION"
  bq --project_id="$PROJECT" --location="$REGION" mk --dataset --description "TransformBiz records. Owned by your business." "$PROJECT:$DATASET" >/dev/null
else step "Your BigQuery data set $DATASET is already there; your records stay as they are"; fi

# ---- The app's own account: reads and writes your records, nothing else -------------------------
SA="tb-app@$PROJECT.iam.gserviceaccount.com"
if ! gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
  step "Creating the app's service account"
  gcloud iam service-accounts create tb-app --display-name="TransformBiz app" --quiet >/dev/null
fi
bind() { gcloud projects add-iam-policy-binding "$PROJECT" --member="$1" --role="$2" --condition=None --quiet >/dev/null 2>&1; }
retry bind "serviceAccount:$SA" roles/bigquery.jobUser || die "Couldn't give the app access to BigQuery."
if ! bq add-iam-policy-binding --member="serviceAccount:$SA" --role=roles/bigquery.dataEditor "$PROJECT:$DATASET" >/dev/null 2>&1; then
  retry bind "serviceAccount:$SA" roles/bigquery.dataEditor || die "Couldn't give the app access to the data set."
fi
# Cloud Build packs the app; newer projects need this role on the default build account.
bind "serviceAccount:$NUM-compute@developer.gserviceaccount.com" roles/run.builder || true

# ---- The app on Cloud Run, behind Google sign-in ------------------------------------------------
URL="https://$SERVICE-$NUM.$REGION.run.app"
AUD="/projects/$NUM/locations/$REGION/services/$SERVICE"
step "Building and starting the app (3 to 6 minutes)"
gcloud beta run deploy "$SERVICE" --source . --region "$REGION" --service-account "$SA" \
  --no-allow-unauthenticated --iap --max-instances 1 --min-instances 0 --memory 512Mi --cpu 1 --concurrency 80 \
  --set-env-vars "TB_PROJECT=$PROJECT,TB_DATASET=$DATASET,TB_BQ_LOCATION=$REGION,TB_ADMIN_EMAIL=$ACCOUNT,IAP_AUDIENCE=$AUD,TB_URL=$URL" \
  --quiet || die "The app didn't start. Run deploy.sh again; if it stops here twice, send us the lines above."

step "Letting your $DOMAIN team sign in"
gcloud beta services identity create --service=iap.googleapis.com --project="$PROJECT" --quiet >/dev/null 2>&1 || true
retry gcloud run services add-iam-policy-binding "$SERVICE" --region "$REGION" --member="serviceAccount:service-$NUM@gcp-sa-iap.iam.gserviceaccount.com" --role=roles/run.invoker --quiet >/dev/null 2>&1 || die "Couldn't connect Google sign-in to the app."
retry gcloud beta iap web add-iam-policy-binding --resource-type=cloud-run --service="$SERVICE" --region="$REGION" --member="domain:$DOMAIN" --role=roles/iap.httpsResourceAccessor --condition=None --quiet >/dev/null 2>&1 || die "Couldn't let $DOMAIN accounts sign in."

cat <<DONE

$(printf '\033[1;32m')TransformBiz is live.$(printf '\033[0m')

  Your web address:  $URL

  1. Open it, signed in as $ACCOUNT, and finish the setup page: enter your license key and
     company details. (Sign-in can take 2 to 3 minutes to start working the first time.)
  2. Add your team under Team & roles, using their $DOMAIN email addresses.

  Your records are in BigQuery, project $PROJECT, data set $DATASET. They belong to you.
  To install an update later, upload the new zip and run deploy.sh again.

DONE
