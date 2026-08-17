const express=require("express");
const session=require("express-session");
const pgSession=require("connect-pg-simple")(session);
const {Pool}=require("pg");
const crypto=require("crypto");
const path=require("path");

const app=express();
const PORT=process.env.PORT||10000;
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.DATABASE_URL?.includes("render.com")?{rejectUnauthorized:false}:undefined});

app.use(express.json({limit:"1mb"}));
app.use(express.urlencoded({extended:true}));
app.use(session({
  store:new pgSession({pool,tableName:"user_sessions",createTableIfMissing:true}),
  secret:process.env.SESSION_SECRET||"change-me",
  resave:false,saveUninitialized:false,
  cookie:{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:1000*60*60*8}
}));
app.use(express.static(path.join(__dirname,"public")));

const seed=[
["About Me","What is my favorite type of food?",["Pizza","Rice","Chicken","Matooke"],0],
["Music","Which music do I enjoy most?",["Afrobeats","Rock","Classical","Country"],0],
["Sports","Which activity would I choose first?",["Football","Basketball","Tennis","Swimming"],0],
["Funny","What would I probably choose on a free day?",["Stay home","Go out","Play games","Sleep all day"],2],
["Personality","Which word describes me best?",["Quiet","Funny","Adventurous","Competitive"],1],
["Dreams & Future","Which place would I most like to visit?",["Paris","Dubai","New York","Cape Town"],1],
["Friendship","What matters most in a good friend?",["Honesty","Popularity","Money","Fame"],0],
["Would I Rather?","Would I rather have...",["A beach holiday","A mountain trip","A city tour","A road trip"],0],
["Gaming","Which would I rather do?",["Play a game","Watch a movie","Read","Listen to music"],0],
["Food","Which drink would I choose?",["Juice","Soda","Water","Tea"],0]
];

async function init(){
 await pool.query(`CREATE TABLE IF NOT EXISTS challenges(
 id SERIAL PRIMARY KEY, code TEXT UNIQUE NOT NULL, creator_name TEXT NOT NULL,
 title TEXT NOT NULL, mode TEXT NOT NULL, questions_json JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 )`);
 await pool.query(`CREATE TABLE IF NOT EXISTS attempts(
 id SERIAL PRIMARY KEY, challenge_id INTEGER NOT NULL REFERENCES challenges(id) ON DELETE CASCADE,
 player_name TEXT NOT NULL, score INTEGER NOT NULL, percentage INTEGER NOT NULL,
 answers_json JSONB NOT NULL, completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), anonymous BOOLEAN DEFAULT FALSE
 )`);
 await pool.query(`CREATE TABLE IF NOT EXISTS questions(
 id SERIAL PRIMARY KEY, category TEXT NOT NULL, question TEXT NOT NULL,
 options_json JSONB NOT NULL, correct_index INTEGER NOT NULL, active BOOLEAN DEFAULT TRUE,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
 )`);
 const {rows}=await pool.query("SELECT COUNT(*)::int AS c FROM questions");
 if(rows[0].c===0) for(const q of seed)
   await pool.query("INSERT INTO questions(category,question,options_json,correct_index) VALUES($1,$2,$3,$4)",[q[0],q[1],JSON.stringify(q[2]),q[3]]);
}
function admin(req,res,next){if(!req.session.admin)return res.status(401).json({error:"Unauthorized"});next();}
function clean(s){return String(s||"").trim().slice(0,120)}
function validQuestions(qs){
 return Array.isArray(qs)&&qs.length===20&&qs.every(q=>q.question&&Array.isArray(q.options)&&q.options.length>=2&&Number.isInteger(q.correctIndex)&&q.correctIndex>=0&&q.correctIndex<q.options.length)
}

app.post("/api/challenges",async(req,res)=>{
 try{
  const {creatorName,title,mode,questions}=req.body;
  if(!clean(creatorName)||!clean(title)||!validQuestions(questions))return res.status(400).json({error:"You must provide exactly 20 valid questions."});
  let code;
  do{code=crypto.randomBytes(5).toString("hex").toUpperCase()}while((await pool.query("SELECT 1 FROM challenges WHERE code=$1",[code])).rowCount);
  await pool.query("INSERT INTO challenges(code,creator_name,title,mode,questions_json) VALUES($1,$2,$3,$4,$5)",[code,clean(creatorName),clean(title),mode||"friends",JSON.stringify(questions)]);
  res.json({code,url:`/challenge.html?code=${code}`});
 }catch(e){console.error(e);res.status(500).json({error:"Could not create challenge."})}
});

app.get("/api/questions",async(req,res)=>{
 const {rows}=await pool.query("SELECT id,category,question,options_json,correct_index FROM questions WHERE active=true ORDER BY id DESC");
 res.json(rows.map(q=>({id:q.id,category:q.category,question:q.question,options:q.options_json,correctIndex:q.correct_index})));
});

app.get("/api/challenges/:code",async(req,res)=>{
 const {rows}=await pool.query("SELECT id,code,creator_name,title,mode,questions_json FROM challenges WHERE code=$1",[req.params.code.toUpperCase()]);
 if(!rows[0])return res.status(404).json({error:"Challenge not found."});
 const r=rows[0];
 res.json({id:r.id,code:r.code,creatorName:r.creator_name,title:r.title,mode:r.mode,questions:r.questions_json.map(q=>({id:q.id,question:q.question,options:q.options}))});
});

app.post("/api/challenges/:code/attempts",async(req,res)=>{
 const c=(await pool.query("SELECT * FROM challenges WHERE code=$1",[req.params.code.toUpperCase()])).rows[0];
 if(!c)return res.status(404).json({error:"Challenge not found."});
 const {playerName,answers,anonymous}=req.body,q=c.questions_json;
 if(!clean(playerName)||!Array.isArray(answers)||answers.length!==20)return res.status(400).json({error:"Complete all 20 questions."});
 let score=0;q.forEach((x,i)=>{if(answers[i]===x.correctIndex)score++});
 const percentage=Math.round(score/20*100);
 await pool.query("INSERT INTO attempts(challenge_id,player_name,score,percentage,answers_json,anonymous) VALUES($1,$2,$3,$4,$5,$6)",[c.id,clean(playerName),score,percentage,JSON.stringify(answers),!!anonymous]);
 res.json({score,percentage});
});

app.post("/api/admin/login",(req,res)=>{
 const u=process.env.ADMIN_USERNAME||"Saudah",p=process.env.ADMIN_PASSWORD||"Zain 2009";
 if(req.body.username!==u||req.body.password!==p)return res.status(401).json({error:"Invalid login."});
 req.session.admin=true;res.json({ok:true});
});
app.post("/api/admin/logout",(req,res)=>req.session.destroy(()=>res.json({ok:true})));
app.get("/api/admin/me",(req,res)=>res.json({admin:!!req.session.admin}));

app.get("/api/admin/stats",admin,async(req,res)=>{
 const [p,c,a,avg]=await Promise.all([
  pool.query("SELECT COUNT(*)::int c FROM attempts"),
  pool.query("SELECT COUNT(*)::int c FROM challenges"),
  pool.query("SELECT COUNT(*)::int c FROM attempts"),
  pool.query("SELECT COALESCE(ROUND(AVG(percentage),1),0) v FROM attempts")
 ]);
 res.json({players:p.rows[0].c,challenges:c.rows[0].c,completed:a.rows[0].c,avg:avg.rows[0].v});
});
app.get("/api/admin/players",admin,async(req,res)=>{
 const {rows}=await pool.query(`SELECT a.id,a.player_name,a.score,a.percentage,a.completed_at,a.anonymous,c.code,c.title,c.creator_name,c.mode
 FROM attempts a JOIN challenges c ON c.id=a.challenge_id ORDER BY a.completed_at DESC`);
 res.json(rows);
});
app.get("/api/admin/questions",admin,async(req,res)=>{
 const {rows}=await pool.query("SELECT id,category,question,options_json,correct_index,active FROM questions ORDER BY id DESC");
 res.json(rows.map(q=>({...q,options:q.options_json,correctIndex:q.correct_index})));
});
app.post("/api/admin/questions",admin,async(req,res)=>{
 const {category,question,options,correctIndex}=req.body;
 if(!category||!question||!Array.isArray(options)||options.length<2)return res.status(400).json({error:"Invalid question"});
 const r=await pool.query("INSERT INTO questions(category,question,options_json,correct_index) VALUES($1,$2,$3,$4) RETURNING id",[clean(category),clean(question),JSON.stringify(options),correctIndex]);
 res.json({id:r.rows[0].id});
});
app.patch("/api/admin/questions/:id",admin,async(req,res)=>{
 const q=req.body;
 await pool.query("UPDATE questions SET category=$1,question=$2,options_json=$3,correct_index=$4,active=$5 WHERE id=$6",[clean(q.category),clean(q.question),JSON.stringify(q.options),q.correctIndex,!!q.active,req.params.id]);
 res.json({ok:true});
});
app.delete("/api/admin/questions/:id",admin,async(req,res)=>{await pool.query("DELETE FROM questions WHERE id=$1",[req.params.id]);res.json({ok:true})});

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
init().then(()=>app.listen(PORT,"0.0.0.0",()=>console.log("Zain#10 Quiz ready on "+PORT))).catch(e=>{console.error(e);process.exit(1)});
