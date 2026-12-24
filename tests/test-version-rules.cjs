global.window=global;for(const f of ['seed','rules','demo'])require('../app/js/'+f+'.js');
(async()=>{const s=App.demoStore,R=App.rules;await s.init();let n=0,bad=0;const ok=(c,m)=>{n++;if(!c){bad++;console.log('FAIL',m)}};
const no=async(re,nm,a)=>{try{await s.call(nm,a);ok(0,nm)}catch(e){ok(re.test(e.message),nm+': '+e.message)}};const P=Object.fromEntries(s.people().map(p=>[p.full_name.split(' ')[0],p.id]));
ok(R.addBusiness('2026-12-28',-1)==='2026-12-25','Mon->Fri');ok(R.addBusiness('2026-12-27',-1)==='2026-12-25','Sun->Fri');
for(const[a,w]of[['1020','TM 1020'],['tm1020','TM 1020'],['TM-1020 ','TM 1020'],['TM 1020','TM 1020'],['TM ',''],['',''],['TMX-5','TM TMX-5']])ok(R.projectNumber(a)===w,a+' -> '+R.projectNumber(a));
for(const[a,w]of[['AHU-1','TM 1020 AHU-1'],['1020 AHU-1','TM 1020 AHU-1'],['TM 1020-AHU-1','TM 1020 AHU-1']])ok(R.unitName('TM 1020',a)===w,a+' -> '+R.unitName('TM 1020',a));
let b=await s.base();ok(b.projects.length===4&&b.projects.every(p=>/^TM \d{4}$/.test(p.number)),'sample numbers '+b.projects.map(p=>p.number));console.log(b.units.map(u=>[u.unit_number,u.ship_date,u.status,R.timing(u,b.settings),u.items_done+'/'+u.items_total].join(' ')).join('\n'));
const g=x=>b.units.find(u=>R.unitName(u.project_number,u.unit_number)===x).unit_id;
await s.signIn(P.Vic);await no(/cannot do this/,'confirm_date',{p_unit:g('TM 1020 RTU-1')});await s.signIn(P.Sam);
await no(/Cannot sign off/,'sign_inspection',{p_unit:g('TM 1020 RTU-1'),p_signature:'data:image/png;base64,A'});
const ship={shipped_at:new Date().toISOString(),carrier:'A',truck:'1'};await no(/loaded unit/,'dispatch_unit',{p_unit:g('TM 1024 AHU-1'),p:ship});await no(/not started/,'dispatch_unit',{p_unit:g('TM 1031 MAU-1'),p:ship});
await no(/needs: manager/,'approve_exception',{p_unit:g('TM 1024 AHU-1'),p_keys:['loaded'],p_reason:'x'});await no(/already dispatched/,'change_date',{p_unit:g('TM 1024 ERV-2'),p_date:'2027-01-01',p_reason:'x'});
await s.signIn(P.Morgan);await s.call('approve_exception',{p_unit:g('TM 1024 AHU-1'),p_keys:['loaded'],p_reason:'x'});await s.signIn(P.Sam);await s.call('dispatch_unit',{p_unit:g('TM 1024 AHU-1'),p:ship});
await no(/reason/,'change_date',{p_unit:g('TM 1020 RTU-2'),p_date:'2027-01-01',p_reason:''});ok((await s.unit(g('TM 1020 RTU-2'))).unit.date_status==='confirmed','rollback');console.log(n+' checks, '+bad+' failed')})()
