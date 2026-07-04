const express=require('express'),cors=require('cors'),path=require('path'),app=express();
const {Pool}=require('pg');
const SECRET=process.env.SECRET_PIN||'5192';
let PRINPIN='9908028366'; // loaded from DB on start
let pool=null;
if(process.env.DATABASE_URL){
  pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}});
  pool.query('SELECT 1').then(()=>console.log('✅ Neon connected!')).catch(e=>console.log('❌ DB:',e.message));
}else{console.log('⚠️ Memory mode');}
let mem={users:[{id:'host',name:'Guna',enrollment:'host',email:'host@gev.edu',role:'admin',class_id:'all',password:'9908028366'}],classes:[],assignments:[],tests:[],marks:[],notifications:[],settings:[{key:'prinpin',value:'9908028366'}],switcher:[]};
let idc=100;const nid=()=>'id'+(++idc);
const ord=n=>{const s=['th','st','nd','rd'],v=n%100;return n+(s[(v-20)%10]||s[v]||s[0]);};
const grd=(m,mx)=>{const p=(m/mx)*100;return p>=90?'A+':p>=80?'A':p>=70?'B+':p>=60?'B':p>=50?'C':'D';};
app.set('trust proxy',1);
app.use(cors());app.use(express.json({limit:'10mb'}));
app.use(express.static(path.join(process.cwd(),'public')));
async function q(sql,params=[]){if(pool){try{const r=await pool.query(sql,params);return r.rows;}catch(e){console.log('DB:',e.message);return[];}}return[];}
async function initDB(){
  if(!pool)return;
  await q(`CREATE TABLE IF NOT EXISTS classes(id TEXT PRIMARY KEY,name TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT,email TEXT,enrollment TEXT,role TEXT,class_id TEXT,password TEXT,phone TEXT,subject TEXT,dob TEXT,address TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS assignments(id TEXT PRIMARY KEY,class_id TEXT,title TEXT,subject TEXT,due_date TEXT,description TEXT,posted_by TEXT,created_at TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS tests(id TEXT PRIMARY KEY,class_id TEXT,name TEXT,subject TEXT,max_marks INTEGER,test_date TEXT,published BOOLEAN)`);
  await q(`CREATE TABLE IF NOT EXISTS marks(id TEXT PRIMARY KEY,test_id TEXT,class_id TEXT,student_name TEXT,student_email TEXT,marks INTEGER,rank INTEGER,rank_label TEXT,grade TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY,class_id TEXT,message TEXT,image TEXT,sent_by TEXT,created_at TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT)`);
  await q(`CREATE TABLE IF NOT EXISTS switcher(id TEXT PRIMARY KEY,device_id TEXT,name TEXT,role TEXT,class_id TEXT,class_name TEXT,enrollment TEXT,email TEXT,password TEXT)`);
  // Load principal PIN from DB
  const r=await q(`SELECT value FROM settings WHERE key='prinpin'`);
  if(r[0]){PRINPIN=r[0].value;console.log('✅ Principal PIN loaded from DB');}
  else{await q(`INSERT INTO settings VALUES('prinpin',$1) ON CONFLICT(key) DO NOTHING`,[PRINPIN]);}
  console.log('✅ Tables ready');
}
initDB().catch(e=>console.log('initDB:',e.message));

app.post('/api/host-login',(req,res)=>{
  if(req.body.pin===SECRET||req.body.pin===PRINPIN)return res.json({success:true});
  res.json({success:false,error:'Wrong PIN'});
});
app.post('/api/change-pin',async(req,res)=>{
  const{current,newPin}=req.body;
  if(current!==PRINPIN)return res.json({success:false,error:'Wrong current PIN'});
  if(!newPin||newPin.length<4)return res.json({success:false,error:'Min 4 digits'});
  PRINPIN=newPin;
  if(pool){await q(`INSERT INTO settings VALUES('prinpin',$1) ON CONFLICT(key) DO UPDATE SET value=$1`,[newPin]);}
  else{const i=mem.settings.findIndex(s=>s.key==='prinpin');if(i!==-1)mem.settings[i].value=newPin;else mem.settings.push({key:'prinpin',value:newPin});}
  res.json({success:true});
});

// Switcher API - saved in Neon not localStorage
app.get('/api/switcher',async(req,res)=>{
  const did=req.query.device_id||'default';
  if(pool)return res.json(await q('SELECT * FROM switcher WHERE device_id=$1',[did]));
  res.json((mem.switcher||[]).filter(x=>x.device_id===did));
});
app.post('/api/switcher',async(req,res)=>{
  const a=req.body;
  const did=a.device_id||'default';
  if(pool){await q(`INSERT INTO switcher VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(id) DO UPDATE SET device_id=$2,name=$3,role=$4,class_id=$5,class_name=$6,enrollment=$7,email=$8,password=$9`,[a.id,did,a.name,a.role,a.class_id||'',a.class_name||'',a.enrollment||'',a.email||'',a.password||'']);}
  else{const arr=mem.switcher||[];const i=arr.findIndex(x=>x.id===a.id&&x.device_id===did);if(i!==-1)arr[i]={...a,device_id:did};else arr.push({...a,device_id:did});mem.switcher=arr;}
  res.json({success:true});
});
app.delete('/api/switcher/:id',async(req,res)=>{
  if(pool){await q('DELETE FROM switcher WHERE id=$1',[req.params.id]);}
  else{mem.switcher=(mem.switcher||[]).filter(x=>x.id!==req.params.id);}
  res.json({success:true});
});
app.patch('/api/switcher/:id/password',async(req,res)=>{
  const{password}=req.body;
  if(pool){await q('UPDATE switcher SET password=$1 WHERE id=$2',[password,req.params.id]);}
  else{const arr=mem.switcher||[];const i=arr.findIndex(x=>x.id===req.params.id);if(i!==-1)arr[i].password=password;}
  res.json({success:true});
});

app.post('/api/login',async(req,res)=>{
  const{email,password}=req.body;
  let u;
  if(pool){const r=await q('SELECT * FROM users WHERE enrollment=$1 OR email=$2',[email,email]);u=r[0];}
  else{u=mem.users.find(u=>u.enrollment===email||u.email===email);}
  if(!u)return res.json({success:false,error:'Wrong credentials'});
  if(password!==SECRET&&password!==u.password)return res.json({success:false,error:'Wrong credentials'});
  const{password:_,...safe}=u;res.json({success:true,user:safe});
});
app.post('/api/profile',async(req,res)=>{
  const{id,name,phone,subject,dob,address,password,new_password}=req.body;
  const isHost=id==='host';
  let u=null;
  if(isHost){u={...mem.users.find(x=>x.id==='host')};}
  else if(pool){const r=await q('SELECT * FROM users WHERE id=$1',[id]);u=r[0]?{...r[0]}:null;}
  else{const f=mem.users.find(x=>x.id===id);u=f?{...f}:null;}
  if(!u)return res.json({success:false,error:'Not found'});
  if(new_password){
    if(password!==u.password)return res.json({success:false,error:'Wrong password'});
    u.password=new_password;
  }
  if(name!==undefined)u.name=name;
  if(phone!==undefined)u.phone=phone;
  if(subject!==undefined)u.subject=subject;
  if(dob!==undefined)u.dob=dob;
  if(address!==undefined)u.address=address;
  if(isHost){const i=mem.users.findIndex(x=>x.id==='host');if(i!==-1)mem.users[i]={...mem.users[i],...u};}
  else if(pool){await q('UPDATE users SET name=$1,phone=$2,subject=$3,dob=$4,address=$5,password=$6 WHERE id=$7',[u.name,u.phone||'',u.subject||'',u.dob||'',u.address||'',u.password,id]);}
  else{const i=mem.users.findIndex(x=>x.id===id);if(i!==-1)mem.users[i]={...mem.users[i],...u};}
  const{password:_,...safe}=u;
  res.json({success:true,user:safe});
});
app.get('/api/classes',async(req,res)=>{if(pool)return res.json(await q('SELECT * FROM classes'));res.json(mem.classes);});
app.post('/api/classes',async(req,res)=>{const{name}=req.body;if(!name)return res.json({success:false,error:'Name required'});const c={id:nid(),name:name.trim()};if(pool){await q('INSERT INTO classes VALUES($1,$2)',[c.id,c.name]);}else{mem.classes.push(c);}res.json({success:true,cls:c});});
app.delete('/api/classes/:id',async(req,res)=>{const id=req.params.id;if(pool){await q('DELETE FROM classes WHERE id=$1',[id]);await q('DELETE FROM users WHERE class_id=$1',[id]);await q('DELETE FROM assignments WHERE class_id=$1',[id]);await q('DELETE FROM tests WHERE class_id=$1',[id]);}else{mem.classes=mem.classes.filter(c=>c.id!==id);mem.users=mem.users.filter(u=>u.class_id!==id);mem.assignments=mem.assignments.filter(a=>a.class_id!==id);mem.tests=mem.tests.filter(t=>t.class_id!==id);}res.json({success:true});});
app.get('/api/users',async(req,res)=>{const{class_id,showpwd}=req.query;let u;if(pool){u=class_id?await q('SELECT * FROM users WHERE role!=$1 AND class_id=$2',['admin',class_id]):await q('SELECT * FROM users WHERE role!=$1',['admin']);}else{u=mem.users.filter(u=>u.role!=='admin');if(class_id)u=u.filter(u=>u.class_id===class_id);}if(!showpwd)u=u.map(({password:_,...u})=>u);res.json(u);});
app.post('/api/users',async(req,res)=>{const{action,user}=req.body;if(action==='add'){let exists;if(pool){const r=await q('SELECT id FROM users WHERE enrollment=$1 OR email=$2',[user.enrollment||'__x__',user.email||'__x__']);exists=r.length>0;}else{exists=!!mem.users.find(u=>u.enrollment===user.enrollment||(user.email&&u.email===user.email));}if(exists)return res.json({success:false,error:'Already exists'});const pwd=user.role==='teacher'?user.name.split(' ')[0].toLowerCase()+'_'+Math.floor(10+Math.random()*90):'welcome123';const u={id:nid(),password:pwd,...user};if(!u.email)u.email=(u.enrollment||nid())+'@gev.edu';if(pool){await q('INSERT INTO users VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',[u.id,u.name,u.email,u.enrollment||'',u.role,u.class_id,u.password,u.phone||'',u.subject||'',u.dob||'',u.address||'']);}else{mem.users.push(u);}return res.json({success:true,user:{...u},generatedPassword:pwd});}if(action==='remove'){if(pool){await q('DELETE FROM users WHERE id=$1',[user.id]);}else{mem.users=mem.users.filter(u=>u.id!==user.id);}return res.json({success:true});}if(action==='edit'){if(pool){await q('UPDATE users SET name=$1 WHERE id=$2',[user.name,user.id]);}else{const i=mem.users.findIndex(u=>u.id===user.id);if(i!==-1)mem.users[i]={...mem.users[i],...user};}return res.json({success:true});}res.json({success:false});});
app.get('/api/students',async(req,res)=>{const{class_id}=req.query;let u;if(pool){u=await q('SELECT * FROM users WHERE role=$1 AND class_id=$2',['student',class_id]);}else{u=mem.users.filter(u=>u.role==='student'&&u.class_id===class_id);}res.json(u.map(({password:_,...u})=>u));});
app.get('/api/assignments',async(req,res)=>{const{class_id}=req.query;if(pool)return res.json(await q('SELECT * FROM assignments WHERE class_id=$1 ORDER BY due_date',[class_id]));res.json(mem.assignments.filter(a=>a.class_id===class_id).sort((a,b)=>new Date(a.due_date)-new Date(b.due_date)));});
app.post('/api/assignments',async(req,res)=>{const a={id:nid(),created_at:new Date().toISOString(),...req.body};if(pool){await q('INSERT INTO assignments VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[a.id,a.class_id,a.title,a.subject||'',a.due_date||'',a.description||'',a.posted_by||'',a.created_at]);}else{mem.assignments.push(a);}res.json({success:true,assignment:a});});
app.delete('/api/assignments/:id',async(req,res)=>{if(pool){await q('DELETE FROM assignments WHERE id=$1',[req.params.id]);}else{mem.assignments=mem.assignments.filter(a=>a.id!==req.params.id);}res.json({success:true});});
app.get('/api/tests',async(req,res)=>{const{class_id}=req.query;if(pool)return res.json(await q('SELECT * FROM tests WHERE class_id=$1 AND published=true',[class_id]));res.json(mem.tests.filter(t=>t.class_id===class_id&&t.published));});
app.get('/api/marks',async(req,res)=>{const{test_id}=req.query;if(pool)return res.json(await q('SELECT * FROM marks WHERE test_id=$1 ORDER BY rank',[test_id]));res.json(mem.marks.filter(m=>m.test_id===test_id).sort((a,b)=>a.rank-b.rank));});
app.post('/api/marks',async(req,res)=>{const{test_name,subject,max_marks,test_date,class_id,students}=req.body;const tid=nid();if(pool){await q('INSERT INTO tests VALUES($1,$2,$3,$4,$5,$6,$7)',[tid,class_id,test_name,subject||'',max_marks,test_date||'',true]);}else{mem.tests.push({id:tid,class_id,name:test_name,subject,max_marks,test_date,published:true});}const s=[...students].sort((a,b)=>Number(b.marks)-Number(a.marks));const nm=s.map((x,i)=>({id:nid(),test_id:tid,student_name:x.name,student_email:x.email||'',marks:Number(x.marks),rank:i+1,rank_label:ord(i+1),grade:grd(Number(x.marks),max_marks),class_id}));if(pool){for(const m of nm)await q('INSERT INTO marks VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',[m.id,m.test_id,m.class_id,m.student_name,m.student_email,m.marks,m.rank,m.rank_label,m.grade]);}else{mem.marks.push(...nm);}const test=pool?(await q('SELECT * FROM tests WHERE id=$1',[tid]))[0]:mem.tests.find(t=>t.id===tid);res.json({success:true,test,marks:nm});});
app.delete('/api/marks/test/:tid',async(req,res)=>{const tid=req.params.tid;if(pool){await q('DELETE FROM marks WHERE test_id=$1',[tid]);await q('DELETE FROM tests WHERE id=$1',[tid]);}else{mem.marks=mem.marks.filter(m=>m.test_id!==tid);mem.tests=mem.tests.filter(t=>t.id!==tid);}res.json({success:true});});
app.get('/api/notifications',async(req,res)=>{const{class_id}=req.query;if(pool)return res.json(await q('SELECT * FROM notifications WHERE class_id=$1 OR class_id=$2 ORDER BY created_at DESC',[class_id,'all']));res.json(mem.notifications.filter(n=>n.class_id===class_id||n.class_id==='all').sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)));});
app.post('/api/notifications',async(req,res)=>{const n={id:nid(),created_at:new Date().toISOString(),...req.body};if(pool){await q('INSERT INTO notifications VALUES($1,$2,$3,$4,$5,$6)',[n.id,n.class_id,n.message,n.image||'',n.sent_by||'',n.created_at]);}else{mem.notifications.push(n);}res.json({success:true,notification:n});});
app.delete('/api/notifications/:id',async(req,res)=>{if(pool){await q('DELETE FROM notifications WHERE id=$1',[req.params.id]);}else{mem.notifications=mem.notifications.filter(n=>n.id!==req.params.id);}res.json({success:true});});
app.get('*',(req,res)=>res.sendFile(path.join(process.cwd(),'public/index.html')));
app.listen(process.env.PORT||3000,()=>console.log('\n✅ GEV running at http://localhost:3000\n'));
