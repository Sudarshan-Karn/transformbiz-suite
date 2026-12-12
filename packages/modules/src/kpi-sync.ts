// KPI tracker: keep metrics fetched from other modules current while a KPI page is open.
import { useEffect } from 'react'
import { useDataVersion } from '@tb/core'
import { syncLinked } from './kpi-sources'

/** Re-fetch linked metrics whenever any record changes. An unchanged number saves nothing, so this settles at once. */
export function useLinkedSync() {
  const v = useDataVersion()
  useEffect(() => { syncLinked() }, [v])
}
