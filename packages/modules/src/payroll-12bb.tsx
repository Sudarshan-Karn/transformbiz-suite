// HR Payroll: Form 12BB, the statement of claims an employee gives the employer for TDS (rule 26C).
import { useRows, money, todayISO, SELLER, demoOnly, type Row } from '@tb/core'
import { declOf } from './payroll-tax'

/** Rent above ₹1 lakh a year needs the landlord's PAN on Form 12BB. */
export const RENT_PAN_LIMIT = 100000
export const needsLandlordPan = (d?: Row) => !!d && d.regime === 'Old' && (+d.rentPaid || 0) > RENT_PAN_LIMIT && !String(d.landlordPan ?? '').trim()

export function Form12BBSheet({ emp, decl }: { emp: string; decl?: Row }) {
  const e = useRows('employees').find((r) => r.id === emp); useRows('taxdecl')
  const d = decl ?? declOf(emp)
  const cell = 'border border-stone-400 px-2 py-1.5 align-top'
  const amt = (v: unknown) => (+(v as number) > 0 ? money(+(v as number)).replace('₹', '') : '—')
  const old = d?.regime === 'Old'
  const rows: [string, string, string, string][] = [
    ['1', 'House rent allowance: rent paid to the landlord', amt(d?.rentPaid), [d?.landlordName ? `Landlord: ${d.landlordName}` : 'Landlord name not given', d?.landlordPan ? `PAN ${d.landlordPan}` : (+d?.rentPaid > RENT_PAN_LIMIT ? 'PAN needed: rent is above ₹1 lakh' : 'PAN not needed below ₹1 lakh')].join('; ') + '. Rent receipts attached.'],
    ['2', 'Leave travel concession or assistance', '—', 'Not claimed'],
    ['3', 'Interest on a loan for the house (section 24(b))', amt(d?.homeLoan), +d?.homeLoan > 0 ? [d?.lenderName ? `Lender: ${d.lenderName}` : 'Lender name not given', d?.lenderPan ? `PAN ${d.lenderPan}` : 'Lender PAN not given'].join('; ') + '. Interest certificate attached.' : 'Not claimed'],
    ['4(A)', 'Section 80C: PPF, ELSS, life insurance, tuition fees and the like', amt(d?.sec80C), +d?.sec80C > 0 ? 'Premium receipts and statements attached' : 'Not claimed'],
    ['4(B)', 'Section 80CCD(1B): National Pension System', amt(d?.nps), +d?.nps > 0 ? 'NPS statement attached' : 'Not claimed'],
    ['4(C)', 'Section 80D: health insurance premium', amt(d?.sec80D), +d?.sec80D > 0 ? 'Policy receipt attached' : 'Not claimed'],
  ]
  return (
    <div className="mx-auto max-w-[760px] bg-white p-8 text-[13px] text-black">
      <div className="text-center"><p className="text-[18px] font-bold">FORM NO. 12BB</p><p className="text-[12px]">(See rule 26C)</p><p className="mt-1 font-semibold">Statement showing particulars of claims by an employee for deduction of tax</p></div>
      <table className="mt-5 w-full border-collapse"><tbody>
        {[['Name and address of the employee', `${e?.name ?? ''}`], ['Permanent Account Number (PAN) of the employee', e?.pan || '—'], ['Financial year', d?.fy ?? '—'], ['Employer', `${SELLER.name}, ${SELLER.address}`], ['Tax regime chosen', d?.regime ?? 'New']].map(([k, v]) => (
          <tr key={k}><td className={cell + ' w-[45%] text-stone-700'}>{k}</td><td className={cell + ' font-semibold'}>{v}</td></tr>
        ))}
      </tbody></table>
      {!old && <p className="mt-3 rounded border border-stone-400 bg-stone-50 px-3 py-2 text-[12px]">Under the new regime these deductions are not allowed, so the employer does not use the amounts below for TDS.</p>}
      <p className="mt-5 font-semibold">Details of claims and evidence</p>
      <table className="mt-2 w-full border-collapse">
        <thead><tr className="bg-stone-100 text-left"><th className={cell + ' w-12'}>S. No.</th><th className={cell}>Nature of claim</th><th className={cell + ' w-28 text-right'}>Amount (₹)</th><th className={cell}>Evidence or particulars</th></tr></thead>
        <tbody>{rows.map(([n, k, v, ev]) => <tr key={n}><td className={cell}>{n}</td><td className={cell}>{k}</td><td className={cell + ' mono text-right'}>{v}</td><td className={cell + ' text-[12px]'}>{ev}</td></tr>)}</tbody>
      </table>
      <p className="mt-6 font-semibold">Verification</p>
      <p className="mt-2 leading-relaxed">I, {e?.name ?? '________________'}, do hereby certify that the information given above is complete and correct.</p>
      <div className="mt-10 grid grid-cols-2 gap-10 text-[12px]">
        <div><p>Place: ____________________</p><p className="mt-3">Date: ____________________</p><p className="mt-3">Designation: {e?.designation ?? ''}</p></div>
        <div className="self-end"><div className="border-t border-black pt-1">Signature of the employee</div><p className="mt-1">Full name: {e?.name ?? ''}</p></div>
      </div>
      <p className="mt-8 text-[11px] text-stone-500">Prepared {todayISO()} from the declaration in My pay. The employee checks it, signs it and hands it in with the proofs.{demoOnly(' Sample data from the TransformBiz demo.')}</p>
    </div>
  )
}
