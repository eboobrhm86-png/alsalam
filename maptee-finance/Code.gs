/**
 * MAPTEE FINANCE — Google Apps Script + Google Sheets
 * Deploy to ONLY MYSELF and Execute as ME. Never publish as Anyone.
 * Time zone: Asia/Baghdad. Currency: IQD.
 */
const MF = {
  title: 'Maptee Finance',
  tz: 'Asia/Baghdad',
  dbProperty: 'MAPTEE_FINANCE_SHEET_ID',
  existingSheetId: '1358cfJSlBh3ciSVeQb5gWK5dXV0mHlfqNHBfGiURCr4',
  schemas: {
    settings: ['key','value'],
    employees: ['id','name','role','salary','start_month','active','created_at','incentive_policy','incentive_limit'],
    incentives: ['id','month','employee_id','amount','notes','created_at','voided','void_reason'],
    clients: ['id','name','contract_value','active','created_at'],
    recurring: ['id','description','category','amount','start_month','active','created_at'],
    accruals: ['id','month','employee_id','name','amount','created_at'],
    invoices: ['id','client_id','service_month','amount','due_date','description','created_at','voided','void_reason'],
    receipts: ['id','invoice_id','date','amount','account','notes','created_at','voided','void_reason'],
    expenses: ['id','date','category','description','amount','client_id','paid','paid_at','account','recurring_id','notes','created_at','voided','void_reason'],
    payroll: ['id','employee_id','month','date','amount','account','notes','created_at','voided','void_reason'],
    transfers: ['id','date','from_account','to_account','amount','notes','created_at','voided','void_reason'],
    audit: ['id','created_at','action','sheet','record_id','detail']
  }
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Maptee Finance | الإدارة المالية')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** The database was already created in the owner's Google Drive.
 * Run once (optional) to validate access and store the spreadsheet ID.
 * Does NOT duplicate, reset, or re-seed any financial data.
 */
function setupMapteeFinance() {
  const ss=SpreadsheetApp.openById(MF.existingSheetId);
  const missing=Object.keys(MF.schemas).filter(name=>!ss.getSheetByName(name));
  if(missing.length) throw new Error('جداول مفقودة: '+missing.join(', '));
  PropertiesService.getScriptProperties().setProperty(MF.dbProperty, ss.getId());
  Logger.log('CONNECTED EXISTING PRIVATE SPREADSHEET: '+ss.getUrl());
  return 'تم ربط قاعدة البيانات الموجودة: '+ss.getUrl();
}

function getAppData(month) {
  month = month_ (month);
  withLock_(() => ensureMonth_(month));
  const all = {};
  Object.keys(MF.schemas).filter(k => k !== 'audit' && k !== 'settings').forEach(k => all[k] = read_(k));
  const settings = settings_();
  const invoices = notVoided_(all.invoices);
  const receipts = notVoided_(all.receipts);
  const expenses = notVoided_(all.expenses);
  const payroll = notVoided_(all.payroll);
  const transfers = notVoided_(all.transfers);
  const monthIncentives = notVoided_(all.incentives).filter(x => x.month === month);
  const accrued = all.accruals.filter(x => x.month === month);
  const invoiceMonth = invoices.filter(x => x.service_month === month);
  const expenseMonth = expenses.filter(x => String(x.date).slice(0,7) === month);
  const receiptMonth = receipts.filter(x => String(x.date).slice(0,7) === month);
  const payrollPaidMonth = payroll.filter(x => String(x.date).slice(0,7) === month);
  const expensePaidMonth = expenses.filter(x => isTrue_(x.paid) && String(x.paid_at).slice(0,7) === month);
  const transInMonth = transfers.filter(x => String(x.date).slice(0,7) === month);
  const revenue = sum_(invoiceMonth,'amount');
  const wages = sum_(accrued,'amount') + sum_(monthIncentives,'amount');
  const operating = sum_(expenseMonth,'amount');
  const cashIn = sum_(receiptMonth,'amount');
  const cashOut = sum_(payrollPaidMonth,'amount') + sum_(expensePaidMonth,'amount');
  const amountReceivedByInvoice = {};
  receipts.forEach(r => { amountReceivedByInvoice[r.invoice_id] = (amountReceivedByInvoice[r.invoice_id] || 0) + Number(r.amount || 0); });
  const detailedInvoices = invoices.map(inv => {
    const paid = amountReceivedByInvoice[inv.id] || 0;
    return Object.assign({},inv,{ paid_amount: paid, remaining: Math.max(0, Number(inv.amount)-paid), overdue: inv.due_date < today_() && paid < Number(inv.amount)});
  });
  const outstanding = detailedInvoices.reduce((s,i) => s + i.remaining,0);
  const unpaidExpenses = expenses.filter(e => !isTrue_(e.paid)).reduce((s,e) => s + Number(e.amount || 0),0);
  const wagesPaidForPeriod = payroll.filter(p => p.month === month).reduce((s,p) => s + Number(p.amount || 0),0);
  const wagesOwedForPeriod = Math.max(0, wages-wagesPaidForPeriod);
  const accounts = {cash: settings.opening_set === 'true' ? Number(settings.opening_cash || 0) : null,
                    bank: settings.opening_set === 'true' ? Number(settings.opening_bank || 0) : null};
  const openingDate = settings.opening_date || today_();
  if (settings.opening_set === 'true') {
    receipts.forEach(r => { if(r.date >= openingDate) accounts[r.account] += Number(r.amount); });
    expenses.forEach(e => { if (isTrue_(e.paid) && e.paid_at >= openingDate) accounts[e.account] += -Number(e.amount); });
    payroll.forEach(p => { if(p.date >= openingDate) accounts[p.account] += -Number(p.amount); });
    transfers.forEach(t => { if(t.date >= openingDate) {accounts[t.from_account] -= Number(t.amount); accounts[t.to_account] += Number(t.amount);} });
  }
  const profitability = all.clients.map(c => {
    const clientInvoices = invoiceMonth.filter(i => i.client_id === c.id);
    const directCosts = expenseMonth.filter(e => e.client_id === c.id);
    return {client_id:c.id, name:c.name, revenue:sum_(clientInvoices,'amount'), direct_costs:sum_(directCosts,'amount'),
      contribution:sum_(clientInvoices,'amount') - sum_(directCosts,'amount')};
  }).filter(x => x.revenue !== 0 || x.direct_costs !== 0);
  return {
    meta: {month:month, today:today_(), dbId: db_().getId(), setupWarning:'الرواتب والمصاريف الثابتة مستوردة من نقاشات سابقة وتحتاج مراجعة.'},
    summary: {revenue:revenue, wages:wages, operating:operating, estimatedProfit:revenue-wages-operating,
      cashIn:cashIn,cashOut:cashOut,netCashChange:cashIn-cashOut,accounts:accounts,
      outstanding:outstanding,unpaidExpenses:unpaidExpenses,wagesOwedForPeriod:wagesOwedForPeriod,
      transferVolume:sum_(transInMonth,'amount')},
    employees: all.employees, clients: all.clients, recurring:all.recurring, accruals:accrued, incentives:monthIncentives,
    invoices:detailedInvoices, receipts:receipts.filter(x=>x.date.slice(0,7)===month),
    expenses:expenseMonth, payroll:payroll.filter(x=>x.month===month), transfers:transInMonth,
    profitability:profitability
  };
}

function addClient(p) {
  return mutate_('إضافة عميل','clients',() => {
    const name=text_(p.name,90), value=moneyNonNegative_(p.contract_value===''||p.contract_value===undefined?0:p.contract_value);
    if(read_('clients').some(c=>String(c.name).trim()===name)) throw new Error('يوجد عميل بنفس الاسم');
    const hasInvoice=p.invoice_amount!==''&&p.invoice_amount!==undefined&&p.invoice_amount!==null&&Number(p.invoice_amount)!==0;
    const received=isTrue_(p.received);
    if(received&&!hasInvoice) throw new Error('أدخل مبلغ العميل حتى يُسجَّل المقبوض');
    let inv=null, rec=null;
    if(hasInvoice){
      const amount=moneyPositive_(p.invoice_amount);
      inv={id:id_(),client_id:'',service_month:month_(p.service_month),amount:amount,due_date:date_(p.due_date||today_()),
        description:optional_(p.description||'خدمات تسويق — مُدخلة عند إضافة العميل',140),created_at:now_(),voided:false,void_reason:''};
      if(received){
        const ra=moneyPositive_(p.receipt_amount===''||p.receipt_amount===undefined?amount:p.receipt_amount);
        if(ra>amount) throw new Error('المقبوض أكبر من مبلغ الفاتورة');
        rec={id:id_(),invoice_id:inv.id,date:cashDate_(p.receipt_date),amount:ra,account:account_(p.account),
          notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''};
      }
    }
    const clientId=id_();
    append_('clients',{id:clientId,name:name,contract_value:value,active:true,created_at:now_()});
    if(inv){inv.client_id=clientId;append_('invoices',inv);auditInsert_('إصدار فاتورة مع إضافة عميل','invoices',inv);}
    if(rec){append_('receipts',rec);auditInsert_('قبض مع إضافة عميل','receipts',rec);}
  });
}
/** mutate_ audits one table only; log extra rows created in the same action. */
function auditInsert_(action,key,row) {
  append_('audit',{id:id_(),created_at:now_(),action:action,sheet:key,record_id:row.id,
    detail:JSON.stringify([{before:null,after:row}]).slice(0,30000)});
}
function updateClient(p) {
  return mutate_('تعديل عميل','clients',() => {
    const record=find_('clients',p.id); if(!record) throw new Error('العميل غير موجود');
    update_('clients',p.id,{name:text_(p.name,90),contract_value:moneyNonNegative_(p.contract_value),active:!!p.active});
  });
}
function addEmployee(p) {
  return mutate_('إضافة موظف','employees',() => {
    append_('employees',{id:id_(),name:text_(p.name,90),role:text_(p.role,90),salary:moneyNonNegative_(p.salary),
      start_month:month_(p.start_month),active:true,created_at:now_(),
      incentive_policy:incentivePolicy_(p.incentive_policy || 'manual_limited'),
      incentive_limit:incentiveLimit_(p.incentive_policy || 'manual_limited')});
  });
}
function updateEmployee(p) {
  return mutate_('تعديل موظف','employees',() => {
    const employee=find_('employees',p.id);
    if(!employee) throw new Error('الموظف غير موجود');
    const policy=incentivePolicy_(p.incentive_policy || employee.incentive_policy || 'manual_limited');
    update_('employees',p.id,{name:text_(p.name,90),role:text_(p.role,90),salary:moneyNonNegative_(p.salary),active:!!p.active,
      incentive_policy:policy,incentive_limit:incentiveLimit_(policy)});
  });
}
/** Add an OPTIONAL incentive for a specific employee and salary month.
 * Incentives increase accrued wages but do not move cash; cash moves when payroll is paid.
 * Standard policy: maximum 15,000 IQD awarded per month, including previous awards.
 * Open policy: manual amount with no preset cap (for Mustafa Alf).
 */
function addIncentive(p) {
  return mutate_('اعتماد حافز يدوي','incentives',() => {
    const employee=find_('employees',p.employee_id);
    if(!employee || !isTrue_(employee.active)) throw new Error('اختر موظفاً نشطاً');
    const month=month_(p.month), amount=moneyPositive_(p.amount);
    ensureMonth_(month);
    const accrual=read_('accruals').find(a=>a.employee_id===employee.id && a.month===month);
    if(!accrual) throw new Error('ماكو استحقاق راتب مسجل لهذا الموظف بهذا الشهر');
    const policy=employee.incentive_policy || 'manual_limited';
    if(policy==='none') throw new Error('الحوافز معطلة لهذا الموظف');
    const existing=notVoided_(read_('incentives')).filter(x=>x.employee_id===employee.id && x.month===month);
    const current=sum_(existing,'amount');
    if(policy==='manual_limited' && amount+current>Number(employee.incentive_limit || 15000))
      throw new Error('تجاوزت الحد الشهري للحافز، المتبقي: '+Math.max(0,Number(employee.incentive_limit || 15000)-current)+' دينار');
    append_('incentives',{id:id_(),month:month,employee_id:employee.id,amount:amount,
      notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function incentivePolicy_(v) {
  if(!['manual_limited','open','none'].includes(v)) throw new Error('نوع الحافز غير صحيح');
  return v;
}
function incentiveLimit_(policy) {return policy==='manual_limited'?15000:0;}

function addRecurring(p) {
  return mutate_('إضافة التزام ثابت','recurring',() => {
    append_('recurring',{id:id_(),description:text_(p.description,120),category:text_(p.category,50),
      amount:moneyPositive_(p.amount),start_month:month_(p.start_month),active:true,created_at:now_()});
  });
}
function toggleRecurring(p) {
  return mutate_('تفعيل التزام ثابت','recurring',() => {
    if(!find_('recurring',p.id)) throw new Error('البند غير موجود');
    update_('recurring',p.id,{active:!!p.active});
  });
}
function addInvoice(p) {
  return mutate_('إصدار فاتورة','invoices',() => {
    if(!find_('clients',p.client_id)) throw new Error('اختر عميلاً موجوداً');
    append_('invoices',{id:id_(),client_id:p.client_id,service_month:month_(p.service_month),
      amount:moneyPositive_(p.amount),due_date:date_(p.due_date),description:optional_(p.description,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function addReceipt(p) {
  return mutate_('قبض من عميل','receipts',() => {
    const inv=find_('invoices',p.invoice_id);
    if(!inv || isTrue_(inv.voided)) throw new Error('الفاتورة غير متوفرة');
    const amount=moneyPositive_(p.amount);
    const received=notVoided_(read_('receipts')).filter(x=>x.invoice_id===inv.id).reduce((s,x)=>s+Number(x.amount),0);
    if(received + amount > Number(inv.amount)+0.0001) throw new Error('الدفعة تتجاوز المبلغ المتبقي من الفاتورة');
    append_('receipts',{id:id_(),invoice_id:inv.id,date:cashDate_(p.date),amount:amount,account:account_(p.account),
      notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function addExpense(p) {
  return mutate_('تسجيل مصروف','expenses',() => {
    if (p.client_id && !find_('clients',p.client_id)) throw new Error('العميل غير موجود');
    const paid=!!p.paid, date=date_(p.date);
    if (paid) cashDate_(date);
    append_('expenses',{id:id_(),date:date,category:text_(p.category,60),description:text_(p.description,140),
      amount:moneyPositive_(p.amount),client_id:p.client_id||'',paid:paid,paid_at:paid?date:'',account:paid?account_(p.account):'',
      recurring_id:'',notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function updateExpense(p) {
  return mutate_('تعديل مصروف/دفعه','expenses',() => {
    const exp=find_('expenses',p.id); if(!exp || isTrue_(exp.voided)) throw new Error('المصروف غير موجود');
    const paid=!!p.paid, amount=moneyPositive_(p.amount);
    update_('expenses',p.id,{amount:amount,paid:paid,paid_at:paid?cashDate_(p.paid_at):'',account:paid?account_(p.account):''});
  });
}
function addPayroll(p) {
  return mutate_('دفع راتب','payroll',() => {
    if(!find_('employees',p.employee_id)) throw new Error('الموظف غير موجود');
    const month=month_(p.month);
    ensureMonth_(month);
    const accrual=read_('accruals').find(a => a.month===month && a.employee_id===p.employee_id);
    if(!accrual) throw new Error('لا يوجد استحقاق راتب لهذا الموظف في الشهر');
    const paid=notVoided_(read_('payroll')).filter(x=>x.employee_id===p.employee_id&&x.month===month).reduce((s,x)=>s+Number(x.amount),0);
    const amount=moneyPositive_(p.amount);
    const bonus=notVoided_(read_('incentives')).filter(x=>x.employee_id===p.employee_id&&x.month===month).reduce((s,x)=>s+Number(x.amount),0);
    if(paid+amount>Number(accrual.amount)+bonus+0.0001) throw new Error('مجموع الدفعات يتجاوز الراتب الأساسي مع الحوافز المعتمدة');
    append_('payroll',{id:id_(),employee_id:p.employee_id,month:month,date:cashDate_(p.date),
      amount:amount,account:account_(p.account),notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function addTransfer(p) {
  return mutate_('تحويل بين الحسابات','transfers',() => {
    let from=account_(p.from_account), to=account_(p.to_account);
    if(from===to) throw new Error('اختر حسابين مختلفين');
    append_('transfers',{id:id_(),date:cashDate_(p.date),from_account:from,to_account:to,
      amount:moneyPositive_(p.amount),notes:optional_(p.notes,140),created_at:now_(),voided:false,void_reason:''});
  });
}
function saveOpeningBalances(p) {
  return mutate_('تحديد الرصيد الافتتاحي','settings',() => {
    if(!/^\d{4}-\d{2}-\d{2}$/.test(p.opening_date||'')) throw new Error('تاريخ الرصيد غير صحيح');
    setSetting_('opening_cash',String(moneyNonNegative_(p.cash)));
    setSetting_('opening_bank',String(moneyNonNegative_(p.bank)));
    setSetting_('opening_date',cashDate_(p.opening_date));
    setSetting_('opening_set','true');
  });
}
function voidFinancialRecord(p) {
  const allowed=['invoices','receipts','expenses','payroll','transfers','incentives'];
  if(!allowed.includes(p.table)) throw new Error('لا يمكن إلغاء هذا النوع من البيانات');
  return mutate_('إلغاء قيد',''+p.table,() => {
    const record=find_(p.table,p.id); if(!record || isTrue_(record.voided)) throw new Error('القيد غير موجود أو ملغي');
    if(p.table==='invoices' && notVoided_(read_('receipts')).some(x=>x.invoice_id===p.id)) throw new Error('لا يمكن إلغاء فاتورة لديها مقبوضات. ألغي المقبوضات أولاً.');
    if(p.table==='incentives') {
      const base=read_('accruals').find(a=>a.employee_id===record.employee_id&&a.month===record.month);
      const otherBonuses=notVoided_(read_('incentives')).filter(x=>x.employee_id===record.employee_id&&x.month===record.month&&x.id!==record.id);
      const paid=notVoided_(read_('payroll')).filter(x=>x.employee_id===record.employee_id&&x.month===record.month);
      if(sum_(paid,'amount')>Number(base?.amount||0)+sum_(otherBonuses,'amount')) throw new Error('لا يمكن إلغاء الحافز بعد صرف مبلغ يتجاوز الراتب المتبقي. راجع دفعات الراتب أولاً.');
    }
    update_(p.table,p.id,{voided:true,void_reason:text_(p.reason,200)});
  });
}

// ---------- Persistence, locking, validation ----------
function db_() {
  const id = PropertiesService.getScriptProperties().getProperty(MF.dbProperty) || MF.existingSheetId;
  return SpreadsheetApp.openById(id);
}
function sheet_(key) { const sh=db_().getSheetByName(key); if(!sh)throw new Error('جدول مفقود: '+key); return sh; }
function read_(key) {
  const sh=sheet_(key); const width=MF.schemas[key].length;
  if(sh.getLastRow()<2)return [];
  return sh.getRange(2,1,sh.getLastRow()-1,width).getValues().map(row=>{
    const obj={}; MF.schemas[key].forEach((c,i)=>obj[c]=row[i]); return obj;
  });
}
function append_(key,obj) {
  const schema=MF.schemas[key];
  sheet_(key).appendRow(schema.map(k=>obj[k]===undefined?'':obj[k]));
}
function find_(key,id) { return read_(key).find(x=>x.id===id); }
function update_(key,id,patch) {
  const sh=sheet_(key), schema=MF.schemas[key];
  if(sh.getLastRow()<2)throw new Error('القيد غير موجود');
  const ids=sh.getRange(2,1,sh.getLastRow()-1,1).getValues();
  const pos=ids.findIndex(row=>row[0]===id);
  if(pos===-1)throw new Error('القيد غير موجود');
  Object.keys(patch).forEach(k=>{
    const col=schema.indexOf(k); if(col===-1)throw new Error('حقل غير صالح');
    sh.getRange(pos+2,col+1).setValue(patch[k]);
  });
}
function settings_(){ const s={}; read_('settings').forEach(x=>{s[x.key]=String(x.value);}); return s; }
function setSetting_(key,value) {
  const sh=sheet_('settings'), existing=read_('settings').findIndex(x=>x.key===key);
  if(existing<0)sh.appendRow([key,value]);else sh.getRange(existing+2,2).setValue(value);
}
function ensureMonth_(month) {
  const timestamp=now_(), existingExpenses=read_('expenses');
  read_('recurring').filter(x=>isTrue_(x.active) && x.start_month<=month).forEach(rec=>{
    const exists=existingExpenses.some(e=>e.recurring_id===rec.id && String(e.date).slice(0,7)===month);
    if(!exists)append_('expenses',{id:id_(),date:month+'-01',category:rec.category,description:rec.description,
      amount:Number(rec.amount),client_id:'',paid:false,paid_at:'',account:'',recurring_id:rec.id,
      notes:'التزام شهري تلقائي — راجع قيمته قبل الدفع',created_at:timestamp,voided:false,void_reason:''});
  });
  const existingAccruals=read_('accruals');
  read_('employees').filter(x=>isTrue_(x.active) && x.start_month<=month).forEach(emp=>{
    if(!existingAccruals.some(x=>x.month===month && x.employee_id===emp.id))
      append_('accruals',{id:id_(),month:month,employee_id:emp.id,name:emp.name,amount:Number(emp.salary),created_at:timestamp});
  });
}
function mutate_(action,key,cb) {
  return withLock_(()=>{
    const settingsTable = key === 'settings';
    const before = settingsTable ? settings_() : read_(key);
    cb();
    const after = settingsTable ? settings_() : read_(key);
    let changed = [], detail = '';
    if (settingsTable) {
      detail = JSON.stringify({before:before,after:after});
    } else {
      const oldById = {};
      before.forEach(row => oldById[row.id] = row);
      changed = after.filter(row => JSON.stringify(oldById[row.id] || null) !== JSON.stringify(row));
      detail = JSON.stringify(changed.map(row => ({before:oldById[row.id] || null,after:row})));
    }
    append_('audit',{id:id_(),created_at:now_(),action:action,sheet:key,
      record_id:changed.map(row=>row.id).join(',').slice(0,800),detail:detail.slice(0,30000)});
    return {ok:true};
  });
}
function withLock_(callback) {
  const lock=LockService.getScriptLock();
  lock.waitLock(30000);
  try {return callback();} finally {lock.releaseLock();}
}
function notVoided_(rows){return rows.filter(x=>!isTrue_(x.voided));}
function isTrue_(v){return v===true||v==='true'||v===1||v==='TRUE';}
function sum_(arr,k){return arr.reduce((s,x)=>s+Number(x[k]||0),0);}
function id_(){return Utilities.getUuid();}
function now_(){return Utilities.formatDate(new Date(),MF.tz,"yyyy-MM-dd'T'HH:mm:ss");}
function today_(){return Utilities.formatDate(new Date(),MF.tz,'yyyy-MM-dd');}
function text_(v,max){const t=String(v===undefined?'':v).trim();if(!t||t.length>max)throw new Error('النص مطلوب وبحد أقصى '+max+' حرف');return cleanText_(t);}
function optional_(v,max){const t=String(v===undefined?'':v).trim();if(t.length>max)throw new Error('النص طويل جداً');return cleanText_(t);}
function cleanText_(v){return /^[=+\-@]/.test(v) ? "'"+v : v;}
function moneyNonNegative_(v){const n=Number(v);if(!Number.isFinite(n)||n<0||n>1e12||Math.round(n)!==n)throw new Error('المبلغ يجب أن يكون عدداً صحيحاً بالدينار العراقي');return n;}
function moneyPositive_(v){const n=moneyNonNegative_(v);if(n<=0)throw new Error('المبلغ يجب أن يكون أكبر من صفر');return n;}
function month_(s){if(!/^\d{4}-(0[1-9]|1[012])$/.test(String(s||'')))throw new Error('الشهر غير صحيح');return String(s);}
function date_(s){s=String(s||'');if(!/^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(s)||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw new Error('التاريخ غير صحيح');return s;}
function account_(v){if(!['cash','bank'].includes(v))throw new Error('اختر الحساب: نقد أو بنك');return v;}

function cashDate_(value){ const day=date_(value); if(day>today_())throw new Error('تاريخ الحركة النقدية ما يگدر يكون بالمستقبل'); return day; }
