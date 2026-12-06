// shared/i18n/completion.js
//
// Strings for the Completion section (owner, 06/12/2026): the hub
// (pages/completion/index.html) and Loan Completed
// (pages/completion/LoanCompleted.html). Load alongside common.js and core.js.

CMI18n.register({
  "completion.title": { km: "Completion", en: "Completion" },
  "completion.hub.loanCompleted": { km: "Loan Completed", en: "Loan Completed" },
  "completion.hub.loanCompletedSub": { km: "កម្ចីដែលបានបញ្ចប់ (ចេញពី OS) តាមខែ សាខា និងមន្ត្រី", en: "Loans that left OS, by month, branch and officer" },
  "completion.hub.projectCompletion": { km: "Project Completion", en: "Project Completion" },
  "completion.hub.projectCompletionSub": { km: "នឹងមកដល់ឆាប់ៗ", en: "Coming soon" },
  "completion.hub.soon": { km: "ឆាប់ៗ", en: "Soon" },

  "completion.lc.title": { km: "Loan Completed", en: "Loan Completed" },
  "completion.lc.month": { km: "ខែ", en: "Month" },
  "completion.lc.branch": { km: "សាខា", en: "Branch" },
  "completion.lc.co": { km: "មន្ត្រីឥណទាន", en: "Credit Officer" },
  "completion.lc.all": { km: "ទាំងអស់", en: "All" },
  "completion.lc.search": { km: "ស្វែងរក LD / CIF / ឈ្មោះ / ទីតាំង", en: "Search LD / CIF / name / location" },
  "completion.lc.kpiCount": { km: "កម្ចីបានបញ្ចប់", en: "Loans completed" },
  "completion.lc.kpiLoanSize": { km: "ទំហំកម្ចីសរុប", en: "Total loan size" },
  "completion.lc.kpiOs": { km: "សមតុល្យចុងក្រោយ", en: "Last OS balance" },
  "completion.lc.kpiWo": { km: "ក្នុងនោះ Written off: {n}", en: "Of which written off: {n}" },
  "completion.lc.paidOff": { km: "បង់ផ្តាច់", en: "Paid off" },
  "completion.lc.writtenOff": { km: "Written off", en: "Written off" },
  "completion.lc.completedOn": { km: "បញ្ចប់ថ្ងៃ", en: "Completed" },
  "completion.lc.disbursed": { km: "បើកថ្ងៃ", en: "Disbursed" },
  "completion.lc.loanSize": { km: "ទំហំកម្ចី", en: "Loan size" },
  "completion.lc.lastOs": { km: "OS ចុងក្រោយ", en: "Last OS" },
  "completion.lc.export": { km: "Excel", en: "Excel" },
  "completion.lc.exportFailed": { km: "Export មិនបានសម្រេច", en: "Export failed" },
  "completion.lc.empty": { km: "មិនមានកម្ចីបានបញ្ចប់ក្នុងការជ្រើសរើសនេះទេ", en: "No completed loans for this selection" },
  "completion.lc.noData": { km: "មិនទាន់មានទិន្នន័យ — ទិន្នន័យនឹងចាប់ផ្តើមក្រោយការ Upload OS លើកក្រោយ (ប្រៀបធៀប OS ថ្មីជាមួយ OS មុន)", en: "No data yet — it starts after the next OS upload (the new OS is compared with the previous one)" },
  "completion.lc.syncNote": { km: "ប្រៀបធៀប OS ចុងក្រោយ: {at} · កម្ចីក្នុង OS: {n}", en: "Last OS comparison: {at} · loans in OS: {n}" },
  "completion.lc.howNote": { km: "កម្ចីដែលមានក្នុង OS មុន ប៉ុន្តែលែងមានក្នុង OS ថ្មី។ «Written off» = មានក្នុងសន្លឹក WO។ តួលេខជាតម្លៃចុងក្រោយក្នុង OS។", en: "Loans in the previous OS that are not in the new one. \"Written off\" = found in the WO sheet. Figures are the last OS values." },
  "completion.lc.sync": { km: "ប្រៀបធៀប OS ឥឡូវ", en: "Compare OS now" },
  "completion.lc.syncing": { km: "កំពុងប្រៀបធៀប OS…", en: "Comparing OS…" },
  "completion.lc.syncDone": { km: "រួចរាល់ — កម្ចីបានបញ្ចប់ថ្មី: {added}", en: "Done — newly completed: {added}" },
  "completion.lc.syncFirst": { km: "បានរក្សាទុក OS បច្ចុប្បន្ន ({n} កម្ចី) — កម្ចីបានបញ្ចប់នឹងចាប់ផ្តើមពី Upload OS លើកក្រោយ", en: "Current OS saved ({n} loans) — completions start from the next OS upload" },
  "completion.lc.syncFailed": { km: "មិនអាចប្រៀបធៀបបាន: {msg}", en: "Could not compare: {msg}" },
  "completion.lc.loadFailed": { km: "មិនអាចទាញទិន្នន័យបាន", en: "Could not load the data" },
  "completion.lc.more": { km: "បង្ហាញ {n} ជួរដំបូង — ប្រើ Filter ឬ Excel សម្រាប់ទាំងអស់", en: "Showing the first {n} — use the filters or Excel for all" },
  "completion.lc.colNo": { km: "ល.រ", en: "No." },
  "completion.lc.colKey": { km: "LD-CIF", en: "LD-CIF" },
  "completion.lc.colName": { km: "ឈ្មោះ", en: "Name" },
  "completion.lc.colProduct": { km: "ផលិតផល", en: "Product" },
  "completion.lc.class": { km: "ចំណាត់ថ្នាក់", en: "Class" },
  "completion.lc.coResp": { km: "ទទួលខុសត្រូវ", en: "Responsible" },
  "completion.lc.location": { km: "ទីតាំង", en: "Location" },
  "completion.lc.colStatus": { km: "ស្ថានភាព", en: "Status" },
  "completion.lc.exportTitle": { km: "Loan Completed — {month} ({n} កម្ចី)", en: "Loan Completed — {month} ({n} loans)" }
});
