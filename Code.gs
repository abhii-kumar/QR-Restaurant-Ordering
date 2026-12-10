/**
 * QR Restaurant Ordering API — Google Apps Script backend
 * Bound to the restaurant Google Spreadsheet.
 * Deploy as Web App: Execute as Me, Access: Anyone.
 * All browser traffic should go through the Netlify Function proxy.
 */
const CFG = {
  SHEETS: {
    MENU: 'Menu', CATEGORIES: 'Categories', ORDERS: 'Orders',
    ITEMS: 'Order_Items', TABLES: 'Tables', PAYMENTS: 'Payments', SETTINGS: 'Settings'
  },
  HEADERS: {
    Menu: ['Item_ID','Name','Category','Description','Price','Image_URL','Available','Sort_Order'],
    Categories: ['Category_ID','Name','Sort_Order','Active'],
    Orders: ['Order_ID','Created_At','Order_Type','Table_ID','Customer_Name','Phone','Notes','Subtotal','Tax','Total','Payment_Method','Payment_Status','Order_Status'],
    Order_Items: ['Order_Item_ID','Order_ID','Item_ID','Item_Name','Quantity','Unit_Price','Line_Total','Item_Notes'],
    Tables: ['Table_ID','Table_Name','Active'],
    Payments: ['Payment_ID','Order_ID','Amount','Method','Status','Recorded_At','Notes'],
    Settings: ['Key','Value']
  }
};

function doGet() {
  return json_({ success: true, service: 'QR Restaurant API', message: 'Use POST through the Netlify API proxy.' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const result = route_(body);
    return json_({ success: true, data: result });
  } catch (err) {
    return json_({ success: false, error: String(err && err.message ? err.message : err) });
  }
}

function route_(p) {
  switch (String(p.action || '')) {
    case 'setupCheck': return { ready: true };
    case 'getCustomerData': return getCustomerData_(p.tableId || '');
    case 'placeOrder': return placeOrder_(p.order || {});
    case 'getOrderStatus': return getOrderStatus_(p.orderId);
    case 'adminLogin': return adminLogin_(p.pin);
    case 'getAdminData': requireAdmin_(p.pin); return getAdminData_();
    case 'updateOrderStatus': requireAdmin_(p.pin); return updateOrderStatus_(p.orderId, p.status);
    case 'markOrderPaid': requireAdmin_(p.pin); return markOrderPaid_(p.orderId, p.method);
    case 'saveMenuItem': requireAdmin_(p.pin); return saveMenuItem_(p.item || {});
    case 'setMenuAvailability': requireAdmin_(p.pin); return setMenuAvailability_(p.itemId, p.available);
    case 'saveTable': requireAdmin_(p.pin); return saveTable_(p.table || {});
    default: throw new Error('Unknown API action.');
  }
}

function setupSystem() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(CFG.HEADERS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = CFG.HEADERS[name];
    if (sh.getLastRow() === 0) {
      sh.getRange(1,1,1,headers.length).setValues([headers]);
      sh.setFrozenRows(1);
      sh.getRange(1,1,1,headers.length).setBackground('#172554').setFontColor('#ffffff').setFontWeight('bold');
    } else {
      const existing = sh.getRange(1,1,1,headers.length).getValues()[0].map(String);
      if (headers.some((h,i) => existing[i] !== h)) throw new Error('Header mismatch in sheet: ' + name + '. Do not rename or reorder the required columns.');
    }
  });
  const defaults = [
    ['RESTAURANT_NAME','My Restaurant'], ['CURRENCY','₹'], ['TAX_PERCENT','0'],
    ['ADMIN_PIN','ChangeThis123'], ['PHONE_REQUIRED','FALSE'], ['ORDER_PREFIX','ORD']
  ];
  const settings = sheet_('Settings');
  const current = readObjects_('Settings').map(x => String(x.Key));
  defaults.forEach(r => { if (!current.includes(r[0])) settings.appendRow(r); });
  if (sheet_('Menu').getLastRow() === 1) {
    sheet_('Menu').getRange(2,1,6,8).setValues([
      ['ITM001','Masala Dosa','Breakfast','Crispy dosa with potato masala',120,'',true,1],
      ['ITM002','Paneer Sandwich','Snacks','Grilled sandwich with paneer',140,'',true,2],
      ['ITM003','Veg Burger','Snacks','Classic vegetable burger',110,'',true,3],
      ['ITM004','Cold Coffee','Beverages','Chilled coffee',100,'',true,4],
      ['ITM005','Margherita Pizza','Main Course','Cheese and tomato pizza',249,'',true,5],
      ['ITM006','French Fries','Snacks','Crispy salted fries',90,'',true,6]
    ]);
  }
  if (sheet_('Categories').getLastRow() === 1) sheet_('Categories').getRange(2,1,4,4).setValues([
    ['CAT01','Breakfast',1,true],['CAT02','Snacks',2,true],['CAT03','Main Course',3,true],['CAT04','Beverages',4,true]
  ]);
  if (sheet_('Tables').getLastRow() === 1) sheet_('Tables').getRange(2,1,8,3).setValues(
    Array.from({length:8},(_,i)=>['T'+String(i+1).padStart(2,'0'),'Table '+(i+1),true])
  );
  SpreadsheetApp.flush();
  return 'Setup complete. Change ADMIN_PIN in Settings before publishing.';
}

function getCustomerData_(tableId) {
  const menu = readObjects_('Menu').filter(x => yes_(x.Available)).sort((a,b)=>(Number(a.Sort_Order)||999)-(Number(b.Sort_Order)||999));
  const cats = readObjects_('Categories').filter(x => yes_(x.Active)).sort((a,b)=>(Number(a.Sort_Order)||999)-(Number(b.Sort_Order)||999));
  const tables = readObjects_('Tables').filter(x => yes_(x.Active));
  const table = tableId ? tables.find(t => String(t.Table_ID) === String(tableId)) : null;
  if (tableId && !table) throw new Error('This table QR is inactive or invalid. Please contact staff.');
  return {
    restaurantName: setting_('RESTAURANT_NAME','My Restaurant'), currency: setting_('CURRENCY','₹'),
    taxPercent: number_(setting_('TAX_PERCENT',0)), phoneRequired: yes_(setting_('PHONE_REQUIRED','FALSE')),
    menu: menu.map(m=>({id:String(m.Item_ID),name:String(m.Name),category:String(m.Category||'Other'),description:String(m.Description||''),price:number_(m.Price),image:safeImage_(m.Image_URL)})),
    categories: cats.map(c=>String(c.Name)), table: table ? {id:String(table.Table_ID),name:String(table.Table_Name)} : null
  };
}

function placeOrder_(data) {
  if (!data || !Array.isArray(data.items) || !data.items.length) throw new Error('Your cart is empty.');
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const available = readObjects_('Menu').filter(x=>yes_(x.Available));
    const menuMap = {}; available.forEach(m=>menuMap[String(m.Item_ID)]=m);
    const type = data.orderType === 'TAKEAWAY' ? 'TAKEAWAY' : 'TABLE';
    const tableId = type === 'TABLE' ? String(data.tableId||'').trim() : '';
    if (type === 'TABLE' && !readObjects_('Tables').some(t=>String(t.Table_ID)===tableId && yes_(t.Active))) throw new Error('Please scan the QR code placed on your table.');
    const clean = []; let subtotal = 0;
    data.items.forEach(it=>{
      const m=menuMap[String(it.id)]; const qty=Math.floor(Number(it.quantity)||0);
      if (!m || qty<1 || qty>30) return;
      const price=number_(m.Price); const line=price*qty; subtotal+=line;
      clean.push({id:String(m.Item_ID),name:String(m.Name),qty,price,line,notes:String(it.notes||'').slice(0,160)});
    });
    if (!clean.length) throw new Error('Your cart contains no valid available items. Refresh the menu and try again.');
    const phone=String(data.phone||'').replace(/[^0-9+ -]/g,'').slice(0,20);
    if (yes_(setting_('PHONE_REQUIRED','FALSE')) && !phone) throw new Error('Please enter your phone number.');
    const taxPercent=number_(setting_('TAX_PERCENT',0)); const tax=Math.round(subtotal*taxPercent)/100; const total=subtotal+tax;
    const now=new Date(); const orderId=String(setting_('ORDER_PREFIX','ORD'))+'-'+Utilities.formatDate(now,Session.getScriptTimeZone(),'yyMMdd-HHmmss')+'-'+Math.floor(1000+Math.random()*9000);
    const ss=SpreadsheetApp.getActiveSpreadsheet();
    ss.getSheetByName('Orders').appendRow([orderId,now,type,tableId,String(data.customerName||'').trim().slice(0,80),phone,String(data.notes||'').slice(0,300),subtotal,tax,total,'COUNTER','UNPAID','NEW']);
    const itemRows=clean.map((x,i)=>[orderId+'-'+(i+1),orderId,x.id,x.name,x.qty,x.price,x.line,x.notes]);
    const itemSheet=ss.getSheetByName('Order_Items'); itemSheet.getRange(itemSheet.getLastRow()+1,1,itemRows.length,8).setValues(itemRows);
    return {orderId,total,currency:setting_('CURRENCY','₹'),status:'NEW',paymentStatus:'UNPAID'};
  } finally { lock.releaseLock(); }
}

function getOrderStatus_(orderId) {
  const id=String(orderId||'').trim(); if(!id) throw new Error('Order ID is required.');
  const o=readObjects_('Orders').find(x=>String(x.Order_ID)===id); if(!o) throw new Error('Order not found.');
  return {orderId:id,status:String(o.Order_Status),paymentStatus:String(o.Payment_Status)};
}
function adminLogin_(pin) { requireAdmin_(pin); return {authenticated:true}; }
function requireAdmin_(pin) {
  const actual=String(setting_('ADMIN_PIN','ChangeThis123'));
  if (!pin || String(pin)!==actual) throw new Error('Admin PIN is incorrect.');
}
function getAdminData_() {
  const ordersRaw=readObjects_('Orders'); const items=readObjects_('Order_Items'); const tables=readObjects_('Tables');
  const tableMap={}; tables.forEach(t=>tableMap[String(t.Table_ID)]=t);
  const itemsMap={}; items.forEach(i=>{(itemsMap[String(i.Order_ID)]||(itemsMap[String(i.Order_ID)]=[])).push({name:String(i.Item_Name),qty:number_(i.Quantity),price:number_(i.Unit_Price),total:number_(i.Line_Total),notes:String(i.Item_Notes||'')});});
  const orders=ordersRaw.map(o=>({
    id:String(o.Order_ID),createdAt:o.Created_At?new Date(o.Created_At).toISOString():'',type:String(o.Order_Type),tableId:String(o.Table_ID||''),tableName:tableMap[String(o.Table_ID)]?String(tableMap[String(o.Table_ID)].Table_Name):'',
    customer:String(o.Customer_Name||''),phone:String(o.Phone||''),notes:String(o.Notes||''),subtotal:number_(o.Subtotal),tax:number_(o.Tax),total:number_(o.Total),paymentStatus:String(o.Payment_Status),status:String(o.Order_Status),items:itemsMap[String(o.Order_ID)]||[]
  })).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const today=Utilities.formatDate(new Date(),Session.getScriptTimeZone(),'yyyy-MM-dd');
  const todays=orders.filter(o=>o.createdAt && Utilities.formatDate(new Date(o.createdAt),Session.getScriptTimeZone(),'yyyy-MM-dd')===today);
  return {
    restaurantName:setting_('RESTAURANT_NAME','My Restaurant'),currency:setting_('CURRENCY','₹'),orders,
    stats:{total:todays.length,pending:todays.filter(o=>['NEW','ACCEPTED','PREPARING','READY'].includes(o.status)).length,completed:todays.filter(o=>['SERVED','COMPLETED'].includes(o.status)).length,sales:todays.filter(o=>o.paymentStatus==='PAID').reduce((s,o)=>s+o.total,0)},
    menu:readObjects_('Menu').map(m=>({id:String(m.Item_ID),name:String(m.Name),category:String(m.Category),description:String(m.Description||''),price:number_(m.Price),image:safeImage_(m.Image_URL),available:yes_(m.Available)})),
    tables:tables.map(t=>({id:String(t.Table_ID),name:String(t.Table_Name),active:yes_(t.Active)}))
  };
}
function updateOrderStatus_(orderId,status) {
  const allowed=['ACCEPTED','PREPARING','READY','SERVED','COMPLETED','REJECTED']; if(!allowed.includes(String(status))) throw new Error('Invalid order status.');
  const sh=sheet_('Orders'); const values=sh.getDataRange().getValues(); const idCol=values[0].indexOf('Order_ID'), statusCol=values[0].indexOf('Order_Status');
  for(let r=1;r<values.length;r++) if(String(values[r][idCol])===String(orderId)){sh.getRange(r+1,statusCol+1).setValue(status);return {updated:true};}
  throw new Error('Order not found.');
}
function markOrderPaid_(orderId,method) {
  const m=String(method||'CASH').toUpperCase(); if(!['CASH','UPI','CARD'].includes(m)) throw new Error('Choose CASH, UPI or CARD.');
  const lock=LockService.getScriptLock(); lock.waitLock(15000);
  try {
    const sh=sheet_('Orders'); const values=sh.getDataRange().getValues(); const h=values[0];
    for(let r=1;r<values.length;r++) if(String(values[r][h.indexOf('Order_ID')])===String(orderId)) {
      if(String(values[r][h.indexOf('Payment_Status')])==='PAID') return {updated:true,alreadyPaid:true};
      const amount=number_(values[r][h.indexOf('Total')]); sh.getRange(r+1,h.indexOf('Payment_Method')+1).setValue(m); sh.getRange(r+1,h.indexOf('Payment_Status')+1).setValue('PAID');
      sheet_('Payments').appendRow(['PAY-'+Utilities.getUuid(),orderId,amount,m,'PAID',new Date(),'Collected at counter']); return {updated:true};
    }
    throw new Error('Order not found.');
  } finally {lock.releaseLock();}
}
function saveMenuItem_(item) {
  const name=String(item.name||'').trim(); if(!name) throw new Error('Item name is required.');
  const price=Number(item.price); if(!isFinite(price)||price<0) throw new Error('Enter a valid item price.');
  const sh=sheet_('Menu'); const values=sh.getDataRange().getValues(); const id=String(item.id||'ITM-'+Utilities.getUuid().slice(0,8));
  const row=[id,name,String(item.category||'Other').trim(),String(item.description||'').slice(0,250),price,safeImage_(item.image),item.available!==false,Number(item.sortOrder)||999];
  const idCol=values[0].indexOf('Item_ID'); for(let r=1;r<values.length;r++) if(String(values[r][idCol])===id){sh.getRange(r+1,1,1,row.length).setValues([row]);return {saved:true,id};}
  sh.appendRow(row); return {saved:true,id};
}
function setMenuAvailability_(itemId,available) {
  const sh=sheet_('Menu'); const values=sh.getDataRange().getValues(); const idCol=values[0].indexOf('Item_ID'), avCol=values[0].indexOf('Available');
  for(let r=1;r<values.length;r++) if(String(values[r][idCol])===String(itemId)){sh.getRange(r+1,avCol+1).setValue(Boolean(available));return {updated:true};}
  throw new Error('Menu item not found.');
}
function saveTable_(table) {
  const id=String(table.id||'').trim().toUpperCase(), name=String(table.name||'').trim(); if(!id||!name) throw new Error('Table ID and name are required.');
  if(!/^[A-Z0-9_-]{1,20}$/.test(id)) throw new Error('Use only letters, numbers, hyphen or underscore in Table ID.');
  const sh=sheet_('Tables'); const values=sh.getDataRange().getValues(); const idCol=values[0].indexOf('Table_ID'); const row=[id,name,table.active!==false];
  for(let r=1;r<values.length;r++) if(String(values[r][idCol])===id){sh.getRange(r+1,1,1,3).setValues([row]);return {saved:true};}
  sh.appendRow(row); return {saved:true};
}
function sheet_(name){const sh=SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);if(!sh)throw new Error('Missing sheet: '+name+'. Run setupSystem() first.');return sh;}
function readObjects_(name){const sh=sheet_(name);if(sh.getLastRow()<2)return[];const v=sh.getDataRange().getValues(),h=v.shift().map(String);return v.filter(r=>r.some(x=>x!==''&&x!==null)).map(r=>{const o={};h.forEach((k,i)=>o[k]=r[i]);return o;});}
function setting_(key,fallback){const rows=readObjects_('Settings');const found=rows.find(x=>String(x.Key)===key);return found?found.Value:fallback;}
function yes_(v){return v===true||['true','1','yes','y'].includes(String(v).toLowerCase());}
function number_(v){const n=Number(v);return isFinite(n)?n:0;}
function safeImage_(url){const s=String(url||'').trim();return /^https:\/\//i.test(s)?s:'';}
function json_(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);}
