/* Installazione:
 *   npm install express express-session sequelize pg pg-hstore \
 *               connect-session-sequelize bcryptjs helmet express-rate-limit
 */
'use strict'
import express from "express";
import fs from "fs/promises";
import bcrypt from "bcryptjs";
import dotenv from "dotenv";
import session from "express-session";
import path from "path";
import multer from "multer";
import {rateLimit} from "express-rate-limit";/*
import {throwError,abandon,startSession,destroySession,sendNotifToDB,ValidationError} from "./funzioni ausiliarie/varie.js"
import {checkConditions} from "./funzioni ausiliarie/checkMissionConditions"
import {requireAdmin,requireAuth} from "./funzioni ausiliarie/authentication"
import {validateMissionInfo,validateCredentials} from "./funzioni ausiliarie/infoValidation"*/
import { Sequelize,DataTypes, Op,QueryTypes  } from "sequelize";
import connectSequelizeStore from "connect-session-sequelize";

export class ValidationError extends Error {}

const categorie= ['Quiz','Cultura locale','Cibo','Fuori casa','Animali','Piante','Arte'];
const ruoli = ["User", "Admin"];
const SequelizeStore = connectSequelizeStore(session.Store);
dotenv.config();
const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const SESSION_SECRET = process.env.SESSION_SECRET;
const SESSION_TTL_MS = 60 * 60 * 1000; // 1 ora/////////
const IS_PROD = process.env.NODE_ENV === "production";
const UPLOAD_DIR = "backend/uploads/";
const UPLOAD_ROOT = path.resolve(UPLOAD_DIR);
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const IMAGE_EXT = [".jpg", ".jpeg", ".png", ".webp"];


if (!DATABASE_URL) {
  console.error("Errore: imposta DATABASE_URL.");
  process.exit(1);
}
if (!SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error("Errore: imposta SESSION_SECRET (almeno 32 caratteri).");
  process.exit(1);
}

// ---------- Database ----------
export const sequelize = new Sequelize(DATABASE_URL, {
  dialect: "postgres",
  logging: false, // mettere console.log per vedere le query SQL
  dialectOptions:
    process.env.DB_SSL === "true"
      ? { ssl: { require: true, rejectUnauthorized: false } }
      : {},
});//rendere il server compatibile con ssl

export const Notification = sequelize.define(
  "Notification",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    state:{type:DataTypes.INTEGER, allowNull:false,defaultValue:0},
    message:{type:DataTypes.STRING, allowNull:false,defaultValue:""}
  },
  { tableName: "Notifications" }
);
//tabella degli utenti
export const User = sequelize.define(
  "User",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    username: {
      type: DataTypes.STRING(254),
      allowNull: false,
      unique: true,
    },
    birthDate:{type:DataTypes.DATEONLY, allowNull:true},
    residence:{type:DataTypes.STRING, allowNull:true},
    favourite:{ type: DataTypes.ENUM({values: categorie}),allowNull:true},
    passwordHash: { type: DataTypes.STRING, allowNull: false },
    accepted: { type: DataTypes.JSONB, allowNull: false,defaultValue:[]},
    stats:{ type: DataTypes.JSONB, allowNull: false,defaultValue:{completed:0,failed:0,accepted:0}},
    points: { type: DataTypes.INTEGER, allowNull: false,defaultValue:0 },
    role: { type: DataTypes.ENUM(...ruoli), allowNull: false, defaultValue: "User" }
  },
  { tableName: "Users" }
);
//tabella delle missioni
export const Mission = sequelize.define(
  "Mission",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    title: { type: DataTypes.TEXT, allowNull: false },
    description: { type: DataTypes.TEXT, allowNull: true },
    points: { type: DataTypes.INTEGER, allowNull: false},
    category: { type: DataTypes.ENUM({values: categorie}), allowNull: false },
    objectives: { type: DataTypes.JSON, allowNull: false },
    timed: { type: DataTypes.BOOLEAN, allowNull: false },
    timeLimit: { type: DataTypes.INTEGER, allowNull: true },
    placeLat: { type: DataTypes.FLOAT, allowNull: true },
    placeLng: { type: DataTypes.FLOAT, allowNull: true },
    conditions: { type: DataTypes.JSON, allowNull: true,defaultValue:{}},
  },
  { tableName: "Missions" }
);//timeLimit è in ore qui
//tabella delle risposte
export const Answer = sequelize.define(
  "Answer",
  {
    id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
    timeLimit: { type: DataTypes.STRING, allowNull: false },
    userId: { type: DataTypes.INTEGER, allowNull: false },
    filename: { type: DataTypes.STRING, allowNull: true },   // nome sul disco
    mimeType: { type: DataTypes.STRING, allowNull: true },
    size: { type: DataTypes.INTEGER, allowNull: true },
    text: { type: DataTypes.TEXT, allowNull: true },
  },
  { tableName: "Answers",
    indexes: [{ unique: true, fields: ["userId", "answerOf"] }]
   }
);

User.hasMany(Notification,{foreignKey: 'notifFor',onDelete: 'CASCADE'});
Notification.belongsTo(User,{ foreignKey: "notifFor",onDelete: 'CASCADE' });
Mission.hasMany(Answer,{foreignKey: 'answerOf',onDelete: 'CASCADE'});
Answer.belongsTo(Mission,{ foreignKey: "answerOf",onDelete: 'CASCADE' });
User.hasMany(Mission,{foreignKey: 'creator',onDelete: 'CASCADE'});
Mission.belongsTo(User,{ foreignKey: "creator",onDelete: 'CASCADE' });
User.hasMany(Answer, { foreignKey: "userId", onDelete: "CASCADE" });//vedere se corretto
Answer.belongsTo(User,{ foreignKey: "userId",onDelete: 'CASCADE' });//
await User.sync({alter:true});
await Mission.sync({alter:true});
await Answer.sync({alter:true});
await Notification.sync({alter:true});//fare migrazione
// tabella delle sessioni su PostgreSQL (tabella "Sessions")
const sessionStore = new SequelizeStore({
  db: sequelize,
  expiration: SESSION_TTL_MS,
  checkExpirationInterval: 15 * 60 * 1000, // pulizia delle sessioni scadute ogni 15 min
});

// ---------- App ----------
const app = express();
const upload = multer({
  dest: UPLOAD_DIR,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
    fileFilter(req, file, cb) {
    const okExt = IMAGE_EXT.includes(path.extname(file.originalname).toLowerCase());
    const okMime = IMAGE_TYPES.includes(file.mimetype);
    if (okExt && okMime) return cb(null, true);
    cb(new ValidationError("Sono ammesse solo immagini JPEG, PNG o WebP."));
  },
});
//vedere se è corretto

// Necessario dietro a un reverse proxy per far funzionare i cookie "secure"
if (IS_PROD) app.set("trust proxy", 1);

app.use(express.json({ limit: "20kb" }));//ricordati che questo limita il peso della richiesta

app.use(
  session({
    name: "sid",
    secret: SESSION_SECRET,
    store: sessionStore,
    resave: false,              // non risalvare sessioni non modificate
    saveUninitialized: false,   // non creare sessioni per visitatori anonimi
    rolling: true,              // rinnova la scadenza a ogni richiesta
    proxy: IS_PROD,
    cookie: {
      httpOnly: true,           // non leggibile da JavaScript nel browser
      secure: IS_PROD,          // solo HTTPS in produzione
      sameSite: "strict",       // protezione base da CSRF
      maxAge: SESSION_TTL_MS,
    },
  })
);

// ---------- Utilità ----------
// Hash fittizio per rendere simile il tempo di risposta quando l'utente non esiste
const DUMMY_HASH = bcrypt.hashSync("password-fittizia", 12);

/*controlla che email e password siano stringhe (e metter email a lowercase)
controlla che siano nel limite di 254 caratteri per 
email e 128 per password
*/
/////////////////
async function failUpload(req, res, status, error) {
  await fs.unlink(req.file.path).catch(() => {});
  return res.status(status).json({ error });
}

function checkCodeword(conditions,codew){
  if(conditions?.codeword){
    if(conditions.codeword!=codew){
      return false;
    }
  }
  return true;
}
function checkBirthdate(conditions,userinfo){
  if(conditions?.birthDate){
    if(userinfo.birthDate==null){return false;}
    const misdate=new Date(conditions.birthDate);
    const usdate=new Date(userinfo.birthDate);
    if(conditions.when=="+"){
      if(misdate.getTime() > usdate.getTime()){
        return false;
      }
    }else if(conditions.when=="-"){
      if(misdate.getTime() <= usdate.getTime()){
        return false;
      }
    }
  }
  return true;
}
function checkResidence(conditions,userinfo){
  if(conditions?.residence){
    if(userinfo.residence==null){return false;}
    if(conditions.inside){
      return conditions.residence==userinfo.residence;
    }else{
      return conditions.residence!=userinfo.residence;
    }
  }
  return true;
}
function checkFavourite(conditions,userinfo){
  if(Number.isInteger(conditions?.favourite) && conditions?.favourite >= 0 && conditions?.favourite < categorie.length){
    if(userinfo.favourite==null){return false;}
    if(categorie[conditions.favourite]!=userinfo.favourite){
      return false;
    }
  }
  return true;
}
function checkConditions(conditions, userinfo,codew){
  let res=true;
  //console.log(conditions,userinfo,codew);
  res=checkCodeword(conditions,codew)&&checkBirthdate(conditions,userinfo)&&checkResidence(conditions,userinfo)
      &&checkFavourite(conditions,userinfo);
  //console.log(res);
  return res;
}
function throwError(m) { throw new ValidationError(m); }//return res.status(401).json({ error: "Non autenticato." });
//la correttezza degli input è affidata al frontend
function validateCredentials(body) {
  let username;
  let password;
  let birthDate=null;
  let residence=null;
  let favourite=null;
  try{
    username = typeof body?.username ==="string" && body?.username!=""? body.username : throwError("email is not defined");
    password = typeof body?.password ==="string" && body?.password!=""? body?.password : throwError("password is not defined");
    birthDate = body?.birthDate !==undefined? body?.birthDate : null;
    residence = body?.residence !==undefined? body?.residence : null;
    favourite = Number.isInteger(body?.favourite) && body.favourite >= 0 && body.favourite < categorie.length ? body?.favourite : null;
  }catch(err){
    return { error: err.message };
  }
  
  if (username.length > 254) return { error: "username non valido." };
  if (password.length < 8 || password.length > 128) {
    return { error: "La password deve avere tra 8 e 128 caratteri." };
  } //questo controlli sono da spostare nel frontend
  return { username, password, birthDate, residence, favourite };
}
async function abandon(userId,misToDelete,field,t=null){
  const userinfo=await User.findByPk(userId,{attributes:["id","accepted"], transaction: t});
  if (!userinfo) return { error: "utente non trovato." };
  const temp=userinfo.accepted.filter(elem => elem.missionId ==misToDelete);
  if(temp.length>0){
    const [, aggiornati]=await sequelize.query(
    `UPDATE "Users"
     SET accepted = COALESCE(
      (SELECT jsonb_agg(elem)
      FROM jsonb_array_elements(accepted) AS elem
      WHERE (elem->'missionId')::int IS DISTINCT FROM CAST(:missionId AS INTEGER)),
      CAST('[]' AS jsonb)),
      stats = jsonb_set(
           stats,
           ARRAY[:campo],
           to_jsonb(GREATEST(COALESCE((stats->:campo)::int, 0) + CAST(:delta AS INTEGER), 0))
         )
      WHERE id = :userId`,
    { replacements: { missionId:misToDelete,userId: userId,delta:1,campo:field}, type: QueryTypes.UPDATE, transaction: t }
    );
    //if (aggiornati === 0) return { error: "duplicate" };
    return { result:"done" }
  }else{
    return {error:"void"};
  }
}
//le informazioni importanti arrivano non vuote, quelle sensibili arrivano criptate, le non importanti possono essere vuote, 
//la correttezza degli input è affidata al frontend
function validateMissionInfo(body) {
  try{
    const title = typeof body?.title === "string" ? body.title : throwError("title is not defined");
    const description = typeof body?.description === "string" ? body.description : throwError("description is not defined");
    const points= Number.isInteger(body?.points) && body.points >= 1 && body.points <= 100 ? body.points : throwError("points is not defined");
    const category = Number.isInteger(body?.category) && body?.category>-1 && body?.category<categorie.length? categorie[body.category] : throwError("category is not defined");
    const objectives = body?.objectives !== undefined ? body.objectives : throwError("objectives is not defined");
    const timed = typeof body?.timed === "boolean"? body.timed : throwError("timed is not defined");
    const timeLimit = typeof body?.timeLimit !== "number" && timed? body.timeLimit : null;
    const placeLat = typeof body?.placeLat === "number" ? body.placeLat : throwError("placeLat is not defined");
    const placeLng = typeof body?.placeLng === "number" ? body.placeLng : throwError("PlaceLng is not defined");
    const conditions = body?.conditions !== undefined ? body.conditions : throwError("conditions is not defined");
    return { title, description,points, category, objectives, timed, timeLimit, placeLat, placeLng, conditions};
  }catch(err){
    return { error:err.message };
  }
}
// Crea una nuova istanza di sessione per l'utente (previene il session fixation)
function startSession(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      //console.log(req.session);
      req.session.save((err2) => (err2 ? reject(err2) : resolve()));
    });
  });
}
//distrugge l'istanza di sessione manualmente
function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}
async function sendNotifToDB(userId,message,status){
  message=message.slice(0, 255);
  status = Number.isFinite(status) ? Math.sign(status) : 0;
  await Notification.create({state:status,message:message,notifFor:userId});
}
// Middleware: richiede un utente autenticato e lo carica dal database
/* prende il token con res.cookies?.token, se c'è chiama jwt.verify passando
token e il segreto a res.user, ciò rende sub e email accessibili dal resto 
del codice dopo il middleware
*/
async function getViewableAnswer(req, res) {///////////////
  const missionId = parseInt(req.params.missionId, 10);
  const answerId = parseInt(req.params.answerId, 10);
  if (!Number.isInteger(missionId) || !Number.isInteger(answerId)) {
    res.status(400).json({ error: "id non valido." });
    return null;
  }
  const answer = await Answer.findOne({
    where: { id: answerId, answerOf: missionId, timeLimit: "delivered" },
  });
  if (!answer || !answer.filename) {
    res.status(404).json({ error: "Non trovata." });
    return null;
  }
  const mission = await Mission.findByPk(missionId, { attributes: ["id", "creator"] });
  if (!mission || mission.creator !== req.user.id) {
    res.status(403).json({ error: "not authorized" });
    return null;
  }
  return answer;
}

async function requireAuth(req, res, next) {
  try {
    if (!req.session.userId) {
      return res.status(401).json({ error: "Non autenticato." });
    }
    const user = await User.findByPk(req.session.userId, {
      attributes:["id", "username", "role"],
    });//il ruolo è riletto ogni volta così da
    if (!user) {
      // L'utente è stato eliminato: invalida la sessione
      await destroySession(req);
      res.clearCookie("sid");
      return res.status(401).json({ error: "Sessione non valida." });
    }
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Troppi tentativi. Riprova tra qualche minuto." },
});

//nel front end si chiede all'utente un lasso di tempo in ore, è passato e salvato nel backend
//il tempo rimasto e/o stato si deve aggiornare sul frontend all'accettazione della missione, al mandare la risposta e al login

function requireRole(...consentiti) {
  return (req, res, next) => {
    if (!consentiti.includes(req.user?.role)) {
      return res.status(403).json({ error: "Permesso negato." });
    }
    next();
  };
}
const requireAdmin = requireRole("Admin");
app.delete("/Admin/deleteMission", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id=req.query?.missionId !== undefined ? req.query.missionId : throwError("Admin/deleteMission:missionId is not defined");
    const missionId = parseInt(id, 10);
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "Admin/deleteMission:missionId non valido." });
    const answers = await Answer.findAll({where:{answerOf:missionId}});
    answers.forEach((elem)=>fs.unlink(`${UPLOAD_DIR}${elem.filename}`).catch(() => {}));
    const eliminate = await Mission.destroy({ where: { id:missionId } });
    if (eliminate === 0) return res.status(404).json({ error: "Admin/deleteMission:Missione non trovata." });
    res.json({ result: "done" });
  } catch (err) {
    next(err);
  }
});

app.get("/Admin/getMissions", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const title=req.query?.title !== undefined ? req.query.title : "";
    let found;
    if(title==""){
      found = await Mission.findAll({limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }else{
      found = await Mission.findAll({ where: { title:title },limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }
    if (found.length===0) return res.status(404).json({ error: "Admin/getMissions:utente/i inesistente/i" });
    res.json({found});
  } catch (err) {
    next(err);
  }
});

app.delete("/Admin/deleteAnswer", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id=req.query?.answerId !== undefined ? req.query.answerId : throwError("Admin/deleteAnswer:missionId is not defined");
    const answerId = parseInt(id, 10);
    if (!Number.isInteger(answerId)) return res.status(400).json({ error: "Admi/deleteAnswer:answerId non valido." });
    const answer = await Answer.findByPk(answerId);
    if(!answer){return res.status(404).json({ error: "Admi/deleteAnswer:risposta non trovata." });}
    const userinfo=await User.findByPk(answer.userId,{attributes:["id","accepted"]});
    if (!userinfo) {return res.status(404).json({ error: "Admi/deleteAnswer:utente non trovato." });}
    userinfo.accepted=userinfo.accepted.filter((elem)=> elem.missionId!=answer.answerOf);
    userinfo.changed("accepted", true);
    await userinfo.save();
    if(answer.filename){await fs.unlink(`${UPLOAD_DIR}${answer.filename}`).catch(() => {});}//vedere cosa fa
    const eliminate = await Answer.destroy({ where: { id:answerId } });
    if (eliminate === 0) return res.status(404).json({ error: "Admin/deleteAnswer:Missione non trovata." });
    res.json({ result: "done" });
  } catch (err) {
    next(err);
  }
});//vedere cosa fa

app.get("/Admin/getAnswers", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const id=req.query?.missionId !== undefined ? req.query.missionId : 0;
    const missionId = parseInt(id, 10);
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "Admin/getAnswers:missionId non valido." });
    let found;
    if(missionId<=0){
      found = await Answer.findAll({limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }else{
      found = await Answer.findAll({ where: { answerOf:missionId },limit:10,offset: page*10,order:[["createdAt","DESC"]]  });
    }
    if (found.length===0) return res.status(404).json({ error: "Admin/getAnswers:risposta/e inesistente/i" });
    res.json({found});
  } catch (err) {
    next(err);
  }
});

app.delete("/Admin/deleteUser", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id=req.query?.userId !== undefined ? req.query.userId : throwError("Admin/deleteUser:missionId is not defined");
    const userId = parseInt(id, 10);
    if(userId==req.user.id){ return res.status(400).json({ error: "Admin/deleteUser:non puoi eliminare te stesso." });}
    if (!Number.isInteger(userId)) return res.status(400).json({ error: "Admin/deleteUser:userId non valido." });
    const answers = await Answer.findAll({where:{userId:userId}});
    answers.forEach((elem)=>fs.unlink(`${UPLOAD_DIR}${elem.filename}`).catch(() => {}));
    const eliminate = await User.destroy({ where: { id:userId } });
    if (eliminate === 0) return res.status(404).json({ error: "Admin/deleteUser:Missione non trovata." });
    res.json({ result: "done" });
  } catch (err) {
    next(err);
  }
});

app.get("/Admin/getUsers", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);    
    if(!Number.isInteger(page) || page < 0){page=0;}
    const username=req.query?.user !== undefined ? req.query.user : "";
    let found;
    if(username==""){
      found = await User.findAll({attributes: { exclude: ["passwordHash"] },limit:10,offset: page*10,order:[["createdAt","DESC"]]});
    }else{
      found = await User.findAll({ where: { username:username },attributes: { exclude: ["passwordHash"] },limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }
    if (found.length===0) return res.status(500).json({ error: "Admin/getUsers:utente/i inesistente/i" });
    res.json({found});
  } catch (err) {
    next(err);
  }
});

app.post("/Admin/notifyUser", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id=req.body?.userId !== undefined ? req.body.userId : throwError("Admin/notifyUser:userId is not defined");
    const mes=typeof req.body.message === "string" &&  req.body.message.trim() && req.body.message.length <= 255? req.body.message : throwError("Admin/notifyUser:mes is not defined or too long");
    const userId = parseInt(id, 10);
    if (!Number.isInteger(userId)) return res.status(400).json({ error: "Admin/notifyUser:userId non valido." });
    if (!(await User.findByPk(userId, { attributes: ["id"] }))) return res.status(404).json({ error: "utente non trovato." });
    await sendNotifToDB(userId,mes,0);
    //if (eliminate === 0) return res.status(404).json({ error: "Missione non trovata." });
    res.json({ result: "done" });
  } catch (err) {
    next(err);
  }
});

// ---------- Rotte ----------
app.post("/register", authLimiter, async (req, res, next) => {
  try {
    const { username, password, birthDate, residence, favourite, error } = validateCredentials(req.body);
    if (error) return res.status(400).json({ error });

    const passwordHash = await bcrypt.hash(password, 12);

    let user;
    try {
      user = await User.create({ username:username, passwordHash:passwordHash,
        birthDate:birthDate,residence:residence,favourite:categorie[favourite]});
    } catch (err) {
      // Il vincolo UNIQUE del database gestisce anche le richieste simultanee
      if (err instanceof Sequelize.UniqueConstraintError) {
        return res.status(409).json({ error: "Username già registrato." });
      }
      throw err;
    }
    await startSession(req, user);
    res.status(201).json({ username: user.username });
  } catch (err) {
    next(err);
  }
});

app.post("/login", authLimiter, async (req, res, next) => {
  try {
    const { username, password, birthDate, residence, favourite, error } = validateCredentials(req.body);
    if (error) return res.status(400).json({ error });

    const user = await User.findOne({ where: { username },attributes: ["id", "username", "role", "passwordHash"]});
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

    if (!user || !ok) {
      return res.status(401).json({ error: "Credenziali non corrette." });
    }

    if(user.role=="Admin"){/*reindirizzare l'admin*/}

    await startSession(req, user);
    res.status(201).json({ username: user.username });
  } catch (err) {
    next(err);
  }
});
//reindirizzare l'admin
app.get("/search", async (req, res, next) =>{
  try{
    let found;
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const wantedCat=req.query?.wantedCat !== undefined ? req.query.wantedCat : throwError("wantedCat is not defined");
    const cat = parseInt(wantedCat);
    if(!Number.isInteger(cat) || cat >= categorie.length){return res.status(400).json({ error: "categoria inesistente." });}
    if(cat<0){
      found=await Mission.findAll({limit:10,offset: page*10,order:[["createdAt","DESC"]]})
    }else{
      found=await Mission.findAll({where:{category:categorie[cat]},limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }
    for(let i=0;i<found.length;i++){
      if (found[i].conditions?.codeword) {
        found[i].conditions = { ...found[i].conditions, codeword: true };   // il client sa che serve, non qual è
      }
    }
    return res.status(200).json({ missions:found });
  }catch(err){
    next(err);
  }
});

app.post("/logout", requireAuth, async (req, res, next) => {
  try {
    await destroySession(req); // elimina la riga dalla tabella Sessions
    res.clearCookie("sid");//session id
    res.status(200).json({ ok: true });//aggiungere {domain:...} o {path:...} se ambe due sono diversi da quelli di default (localhost e /)
  } catch (err) {
    next(err);
  }
});

app.get("/Welcome", requireAuth, (req, res) => {
  res.status(201).json({ username: req.user.username });
});

//da una lista di missioni escludendo quelle create dal client chiamante, in caso si mandi un parametro di ricerca, filtrerà per esso
app.get("/Missioni/search",requireAuth, async (req, res, next) =>{
  try{
    let found;
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const wantedCat=req.query?.wantedCat !== undefined ? req.query.wantedCat : throwError("wantedCat is not defined");
    const cat = parseInt(wantedCat);
    if(!Number.isInteger(cat) || cat >= categorie.length){return res.status(400).json({ error: "categoria inesistente." });}
    if(cat<0){
      found=await Mission.findAll({where:{creator:{[Op.ne]:req.user.id}},limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }else{
      found=await Mission.findAll({where:{category:categorie[cat], creator:{[Op.ne]:req.user.id}},limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    }
    for(let i=0;i<found.length;i++){
      if (found[i].conditions?.codeword) {
        found[i].conditions = { ...found[i].conditions, codeword: true };   // il client sa che serve, non qual è
      }
    }
    //console.log(found);
    return res.status(200).json({ missions:found });
  }catch(err){
    next(err);
  }
});
// crea una nuova missione dati una serie di informazioni
app.post("/Missions/createNew", requireAuth, async (req, res, next) => {
  try {
    const creator = req.user?.id;
    const { title, description,points, category, objectives, timed, timeLimit, placeLat, placeLng, conditions, error } = 
      validateMissionInfo(req.body);
    if (error) return res.status(400).json({ error });
    
    await Mission.create({ title, description, points, category, objectives, timed, timeLimit, placeLat, placeLng, 
      conditions, creator});//credo che creator debba sempre stare alla fine
    await sendNotifToDB(creator,"Missione creata",0);  
    return res.status(201).json({ result:"done" });
    //JSON di postgress accetta array di json
  } catch (err) {
    next(err);
  }
});

//accetta una missiione dalla lista di quelle visibili in Missions, controlla che esista, controlla che l'utente 
//soddisfi le condizioni di partecipazione, calcola la deadline in , crea entry in Answer, aggiorna il accepted in Users con 
//lo stato e l'id della missione e manda notifica dell'accettazione
app.put("/Missioni/accept",requireAuth, async (req, res, next) =>{//id utente, id missione, condozioni di partecipazione
  try{
    const missionId=typeof req.body?.missionId === "number"? req.body.missionId : throwError("missionId is not defined");
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });
    const found=await Mission.findByPk(missionId,{attributes:["id","title","conditions","creator","timed","timeLimit"]});
    if (!found) return res.status(404).json({ error: "missione non trovata." });
    const userinfo=await User.findByPk(req.user.id,{attributes:["id","birthDate","residence","favourite","accepted"]});
    if (!userinfo) return res.status(404).json({ error: "utente non trovato." });
    const codew = req.body?.userword !==undefined ? req.body.userword : "";
    //console.log(userinfo.birthDate,userinfo.residence,userinfo.favourite);
    if(found && found.creator!=req.user.id){
      //console.log(found.conditions);
      const temp=checkConditions(found.conditions,userinfo,codew);
      const check=await Answer.findOne({where:{userId:req.user.id,answerOf:found.id}})
      if(check){
        /*userinfo.accepted=userinfo.accepted.filter((elem)=> elem.missionId!=found.id);
        userinfo.changed("accepted", true);
        await userinfo.save();*/
        return res.status(409).json({ error: "hai già partecipato a questa missione." });
      }
      if(temp){
        let deadline;
        if(found.timed){
          deadline= new Date(Date.now() + (found.timeLimit+1) * 60 * 60 * 1000).toISOString();//vedere se il +1 è necessario
          //deadline=`${tmp.getFullYear()}-${tmp.getMonth()}-${tmp.getDay()}T${tmp.getHours()}:00:00`;
        }else{
          deadline="";
        }
        await Answer.create({timeLimit:deadline,userId:req.user.id,answerOf:found.id});
        //aggiunge missione a accepted senza duplicati
        const [, aggiornati] = await sequelize.query(
          `UPDATE "Users"
            SET accepted = accepted || jsonb_build_array(jsonb_build_object('missionId', CAST(:missionId AS INTEGER),'status','accepted')),
            stats = jsonb_set(stats, '{accepted}', to_jsonb(COALESCE((stats->'accepted')::int, 0) + 1))
            WHERE id = :userId
            AND NOT accepted @> jsonb_build_array(jsonb_build_object('missionId', CAST(:missionId AS INTEGER)))`,
          { replacements: { missionId, userId: req.user.id}, type: QueryTypes.UPDATE }
        );
        if (aggiornati === 0) return res.status(409).json({ error: "duplicate" });
        
        await sendNotifToDB(req.user.id,`Missione:"${found.title}" accettata`,0);  
        return res.status(200).json({ timeLeft:found.timeLimit })
      }else{
        return res.status(200).json({ result:"not qualified" })
      }
    }else{
      return res.status(404).json({ error:"void" })
    }
  }catch(err){
    next(err);
  }
});//vedere se il + 1 è necessario

//cancella una missione
app.delete("/AreaPersonale/deleteMission", requireAuth, async (req, res, next) => {
  try {
    const id=req.query?.missionId !== undefined ? req.query.missionId : throwError("missionId is not defined");
    const missionId = parseInt(id, 10);
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });
    const answers = await Answer.findAll({where:{answerOf:missionId}});
    answers.forEach((elem)=>fs.unlink(`${UPLOAD_DIR}${elem.filename}`).catch(() => {}));
    const eliminate = await Mission.destroy({ where: { id:missionId,creator:req.user.id} });
    if (eliminate === 0) return res.status(404).json({ error: "Missione non trovata." });
    res.status(200).json({ result: "done" });
  } catch (err) {
    next(err);
  }
});

//cancella una notifica
app.delete("/AreaPersonale/deleteNotif", requireAuth, async (req, res, next) => {
  try{
    const id=req.query?.notifId !== undefined ? req.query.notifId : throwError("notifId is not defined");
    const notifId = parseInt(id, 10);
    if (!Number.isInteger(notifId)) return res.status(400).json({ error: "notifId non valido." });
    const eliminato = await Notification.destroy({where:{id:notifId,notifFor:req.user.id}});
    if (eliminato === 0) return res.status(404).json({ error: "Notifica non trovata." });
    return res.status(200).json({result:"done"});
  }catch(err){
    next(err);
  }
});

app.delete("/AreaPersonale/deleteUser", requireAuth, async (req, res, next) => {
  try {
    const answers = await Answer.findAll({where:{userInfo:req.user.id}});
    answers.forEach((elem)=>fs.unlink(`${UPLOAD_DIR}${elem.filename}`).catch(() => {}));
    const eliminate = await User.destroy({ where: { id:req.user.id} });
    if (eliminate === 0) return res.status(404).json({ error: "Utente non trovata." });
    res.status(200).json({ result: "done" });
  } catch (err) {
    next(err);
  }
});

//restituisce 20 notifiche alla volta
app.get("/AreaPersonale/getNotif", requireAuth, async (req, res, next) => {
  try{
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const found = await Notification.findAll({where:{notifFor:req.user.id}, order:[["createdAt","DESC"]],limit:20,offset: page*20});
    return res.status(200).json({found});
  }catch(err){
    next(err);
  }
});
//manda la foto e/o il messaggio di risposta, controllando che la missione sia in accepted, non abbia stato pending 
// (può avere solo stato accepted e pending li) e controlla che la missione non sia scaduta
app.post("/AreaPersonale/sendAnswer/:missionId",[requireAuth,upload.single("image")], async (req, res, next) =>{//id utente, id missione, condozioni di partecipazione
  try{
    if (!req.file) return res.status(400).json({ error: "Immagine mancante o tipo non valido." });
    const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
    if (text.length > 1000) {return failUpload(req, res, 400, "Testo troppo lungo (max 1000 caratteri)." );}
    const missionId = parseInt(req.params.missionId, 10);
    if (!Number.isInteger(missionId)) {return failUpload(req, res, 400, "missionId non valido."  );};
    let userinfo=await User.findByPk(req.user.id,{attributes:["id","accepted"]});
    if (!userinfo){return failUpload(req, res, 404,"utente non trovato.");}

    let temp=userinfo.accepted.filter((elem)=> elem.missionId==missionId);
    if(temp.length<=0){return failUpload(req, res, 400,"non è possibile mandare una risposta a una missione non accettata");}
    if(temp[0].status=="pending"){return failUpload(req, res, 400,"hai già mandato una risposta");}
    
    const mission = await Mission.findOne({where:{id:missionId,creator:{[Op.ne]:req.user.id}}});
    if(!mission){      
      userinfo.accepted=userinfo.accepted.filter((elem)=> elem.missionId!=missionId);
      userinfo.changed("accepted", true);
      await userinfo.save();
      failUpload(req, res, 404,"missione non esistente.");
    }
    const answer=await Answer.findOne({where: {answerOf: missionId,userId:req.user.id}})
    if(!answer){return failUpload(req, res, 404,"non è possibile trovare la risposta" );}
    /*
    if(answer.timeLimit!="timeout"){
      if(Date.now()>new Date(answer.timeLimit)){
        const result=await Answer.update({timeLimit:"timeout"},{where: {id:answer.id}});
        if(result[0] == 0) {return res.status(404).json({ error: "non è stato possibile aggiornare stato della risposta" });}
        const result1 =await abandon(answer.userId,answer.answerOf,"failed");
        if(!result1.error){await sendNotifToDB(answer.userId,`"${mission.title}" è scaduta`,-1);}
        return res.status(403).json({ error: "missione scaduta" });
      }
    }*/
    const tl = answer.timeLimit;
    if (["delivered","approved","rejected"].includes(tl)) return failUpload(req, res, 409, "risposta già consegnata.");
    const scaduta = tl === "timeout" || (tl !== "" && Date.now() > new Date(tl).getTime());
    if (scaduta) {
      if (tl !== "timeout") {
        const [ret]=await Answer.update({where:{id:answer.id},timeLimit: {[Op.notIn]:["delivered","approved","rejected","timeout"]}});
        if(ret[0] == 0) {return res.status(500).json({ error: "non è stato possibile aggiornare stato della risposta" });}
        const r = await abandon(answer.userId, answer.answerOf, "failed");
        if (!r.error) await sendNotifToDB(answer.userId, `"${mission.title}" è scaduta`, -1);
      }
      return failUpload(req, res, 403,"missione scaduta" );
    }
    
    const [result]=await Answer.update({timeLimit:"delivered",filename: req.file.filename, mimeType: req.file.mimetype,
      size: req.file.size,text:text},{where: {id:answer.id}});//sanitizzare il testo
    if(result[0] == 0) {return res.status(404).json({ error: "non è stato possibile mandare la risposta" });}
    for(let i = 0; i < userinfo.accepted.length; i++){
      if(userinfo.accepted[i].missionId==missionId){
        userinfo.accepted[i].status="pending";
      }
    }
    userinfo.changed("accepted", true);
    await userinfo.save();
    await sendNotifToDB(req.user.id,`Risposta alla missione:"${mission.title}" in stato di attesa di essere controllata dal creatore della missione`,0); 
    res.status(201).json({ id: answer.id });
  }catch(err){
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    next(err);
  }
});//sanitizzare il testo

//per accettare una risposta, manda notifica
app.delete("/AreaPersonale/missioniCreate/:answerId/accept", requireAuth, async (req, res, next) => {
  try{
    const answerId = parseInt(req.params.answerId, 10);
    if (!Number.isInteger(answerId)) return res.status(400).json({ error: "anserId non valido." });
    const answer = await Answer.findByPk(answerId);
    if (!answer) return res.status(404).json({ error: "risposta non trovata." });
    //if(answer.timeLimit=="delivered"){
    const mission = await Mission.findByPk(answer.answerOf);
    if (!mission) return res.status(404).json({ error: "missione non trovata." });
    //if(mission.creator==req.user.id && answer.answerOf==mission.id){
    if (mission.creator !== req.user.id || answer.answerOf!==mission.id) return res.status(403).json({ error: "not authorized" });
    try {
      await sequelize.transaction(async (t) => {
        const [n] = await Answer.update(
          { timeLimit: "approved" },
          { where: { id: answer.id, timeLimit: "delivered" }, transaction: t }
        );
        if (n === 0) throw new ConflictError("risposta già valutata.");

        // 2. effetti, nella stessa transazione: se uno fallisce, torna tutto com'era
        const r = await abandon(answer.userId, answer.answerOf, "completed", t);
        if (r.error) throw new ConflictError("missione non più accettata dall'utente.");
        await User.increment("points", { by: mission.points, where: { id: answer.userId }, transaction: t });
      });
    } catch (err) {
      if (err instanceof ConflictError) return res.status(409).json({ error: err.message });
      throw err;
    }
    if(answer.filename){await fs.unlink(`${UPLOAD_DIR}${answer.filename}`).catch(() => {});}//vedere cosa fa 
    //const [ret]=await answer.update({ timeLimit: "approved" });
    //await answer.destroy();
    await sendNotifToDB(answer.userId,`Risposta alla missione:"${mission.title}" è corretta`,1);
    return res.json(result);
    /*}else{
      return res.status(403).json({ error: "not authorized" });
    }
    }else{
      return res.status(409).json({ error: "risposta non ancora consegnata." })
    }*/
  }catch(err){
    next(err);
  }
});//vedere cosa fa
//se si vuole che cancellino la entry in answer rimuovere il commento

//per rifiutare una risposta, manda notifica
app.delete("/AreaPersonale/missioniCreate/:answerId/reject", requireAuth, async (req, res, next) => {
  try{
    const answerId = parseInt(req.params.answerId, 10);
    if (!Number.isInteger(answerId)) return res.status(400).json({ error: "answerId non valido." });
    const answer = await Answer.findByPk(answerId);
    if (!answer) return res.status(404).json({ error: "risposta non trovata." });
    if(answer.timeLimit=="delivered"){
      const mission = await Mission.findByPk(answer.answerOf);
      if (!mission) return res.status(404).json({ error: "missione non trovata." });
      if(mission.creator==req.user.id && answer.answerOf==mission.id){
        const result =await abandon(answer.userId,answer.answerOf,"failed");
        if(result?.error){return res.status(409).json({ error: "errore durante l'attribuzione dell'esito" });}
        if(answer.filename){await fs.unlink(`${UPLOAD_DIR}${answer.filename}`).catch(() => {});}//vedere cosa fa
        const [ret]=await answer.update({ timeLimit: "rejected" });
        if(ret[0] == 0) {return res.status(500).json({ error: "non è stato possibile aggiornare stato della risposta" });}
        await answer.destroy();//per permettere all'utente di riprovare
        await sendNotifToDB(answer.userId,`Risposta alla missione:"${mission.title}" è sbagliata`,-1);
        return res.json(result);
      }else{
        return res.status(403).json({ error: "not authorized" });
      }
    }else{
      return res.status(409).json({ error: "risposta non ancora consegnata." })
    }
  }catch(err){
    next(err);
  }
});
//se si vuole che cancellino la entry in answer rimuovere il commento

// Dati della risposta: testo e indirizzo della foto
/*app.get("/AreaPersonale/missioniCreate/:missionId/:answerId", requireAuth, async (req, res, next) => {
  try {
    const answer = await getViewableAnswer(req, res);
    if (!answer) return;
    return res.json({
      text: answer.text,
      imageUrl: `/AreaPersonale/missioniCreate/${answer.answerOf}/${answer.id}/image`,
    });
  } catch (err) {
    next(err);
  }
});*/
//usare <img src="/AreaPersonale/missioniCreate/5/12/image"> nel frontend se stanno sullo stesso host
// La foto vera e propria, letta da uploads/
app.get("/AreaPersonale/missioniCreate/:missionId/:answerId/image", requireAuth, async (req, res, next) => {
  try {
    const answer = await getViewableAnswer(req, res);
    if (!answer) return;

    // multer salva i file senza estensione: il tipo va impostato a mano dal valore salvato
    const safe = IMAGE_TYPES.includes(answer.mimeType);
    res.set({
      "Content-Type": safe ? answer.mimeType : "application/octet-stream",
      "Content-Disposition": safe ? "inline" : "attachment",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    });
    res.sendFile(answer.filename, { root: UPLOAD_ROOT, dotfiles: "deny" }, (err) => {
      if (err && !res.headersSent) {
        res.status(err.code === "ENOENT" ? 404 : 500).json({ error: "File non disponibile." });
      }
    });
  } catch (err) {
    next(err);
  }
});///////////

app.get("/AreaPersonale/missioniCreate/:missionId", requireAuth, async (req, res, next) => {
  try {
    const missionId = parseInt(req.params.missionId, 10);
    let page = parseInt(req.query?.page, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });

    const mission = await Mission.findByPk(missionId);
    if (!mission) return res.status(404).json({ error: "missione non trovata." });
    if(mission.creator!=req.user.id){return res.status(403).json({ error: "not authorized" });}
    const found = await Answer.findAll({attributes: ['id','text','answerOf'],
      where:{ answerOf: missionId, timeLimit: "delivered" },limit:10,offset: page*10,order:[["createdAt","DESC"]]});/////
    if (found.length===0) return res.status(404).json({ error: "non ci sono risposte." });
    let answers =[];
    found.forEach((elem)=>{answers.push({
      text: elem.text,
      imageUrl: `/AreaPersonale/missioniCreate/${elem.answerOf}/${elem.id}/image`,
    });})
    return res.json(answers);
  } catch (err) {
    next(err);
  }
});

//lista di missioni create
app.get("/AreaPersonale/missioniCreate", requireAuth, async (req, res, next) => {
  try{
    const pagestr=req.query?.page !== undefined ? req.query.page : 0;
    let page = parseInt(pagestr, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const answer = await Mission.findAll({where:{creator:req.user.id},limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    if (answer.length===0) {
      return res.status(404).json({ error: "nessuna missione creata." });
    }
    res.json(answer);
  }catch(err){
    next(err);
  }
});

//lista di tutte le misisoni accettate, controllando che si abbia accettato missioni, se la entry in Answers esiste già 
// (e quindi si ha già fatto tutte le operazioni su questa route per la missione) e che la missione non sia scaduta 
app.get("/AreaPersonale/missioniAccettate", requireAuth, async (req, res, next) => {
  try{
    let page = parseInt(req.query?.page, 10);
    if(!Number.isInteger(page) || page < 0){page=0;}
    const userinfo=await User.findByPk(req.user.id,{attributes:["id","accepted"]});
    if (!userinfo) {return res.status(404).json({ error: "utente inesistente." });}
    if (userinfo.accepted.length===0) {return res.status(404).json({ error: "nessuna missione accettata." });}
    const ids = userinfo.accepted.map((el) => el.missionId);
    //calcolare tempo rimasto per le missioni a tempo
    const rest=await Mission.findAll({where:{id:ids},attributes: {exclude: ['conditions','createdAt','updatedAt']},limit:10,offset: page*10,order:[["createdAt","DESC"]] });
    if(rest.length==0){
      return res.status(404).json({ error: "nessuna missione accettata." });
    }
    /*
    for(let i=0;i<rest.length;i++){
      if(rest[i].timed){
        const temp =new Date(rest[i].timeLimit);
        rest[i].timeLimit=(temp.getTime()-Date.now())/1000;//vedere se conviene restituire i secondi
      }
    }
    return res.json({missions:rest,states:states});*/
    const answers = await Answer.findAll({ where: { userId: req.user.id, answerOf: ids }, attributes: ["answerOf", "timeLimit"] });
    const deadlines = new Map(answers.map((a) => [a.answerOf, a.timeLimit]));

    const expired = [];
    const missions =rest.map((m) => {
      const plain = m.toJSON();
      plain.state = userinfo.accepted.find((el) => el.missionId === m.id)?.status;
      const dl = deadlines.get(m.id);
      plain.secondsLeft = null;
      if (m.timed && dl && dl !== "delivered") {
        plain.secondsLeft = dl === "timeout" ? 0 : Math.max(0, Math.floor((new Date(dl).getTime() - Date.now()) / 1000));
      }
      if (plain.state === "accepted" && plain.secondsLeft === 0) {expired.push(m)};
      return plain;
    });
    for (const m of expired) {
      const r = await abandon(req.user.id, m.id, "failed");
      if (!r.error) await sendNotifToDB(req.user.id, `"${m.title}" è scaduta`, -1);
    }
    return res.json({ missions });
  }catch(err){
    next(err);
  }
});

//abandona una misisone accettata, segnandola come fallita e impedendo all'utente di accettarla di nuovo
app.delete("/AreaPersonale/missioniAccettate/abandon",requireAuth, async (req, res, next) =>{//id utente, id missione, condozioni di partecipazione
  try{
    const missionId = parseInt(req.query?.missionId, 10);
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });
    const usr=await User.findByPk(req.user.id,{attributes:["id","accepted"]});
    const found=usr.accepted.filter((elem)=> elem.missionId==missionId);
    if (found.length === 0) return res.status(404).json({ error: "missione non accettata." });
    if(found[0].status === "pending"){return res.status(400).json({ error: "risposta già mandata." })}
    const result= await abandon(req.user.id,missionId,"failed");

    const mission =await Mission.findByPk(missionId,{attributes:["id","title"]});
    if (!mission) return res.status(404).json({ error: "missione non trovata." });
    if(!result.error){await sendNotifToDB(req.user.id,`missione:"${mission.title}" abbandonata`,-1);}
    return res.status(200).json(result);
  }catch(err){
    next(err);
  }
});//chiedere se  const pagestr=req.query?.page !== undefined ? req.query.page : 0; è necessario

//il client mette nei campi non modificati gli stessi valori 
app.put("/AreaPersonale/changeInfo",requireAuth, async (req, res, next) =>{//id utente, id missione, condozioni di partecipazione
  try{
    const birthDate = req.body?.birthDate !== undefined ? req.body.birthDate : null;
    const residence = req.body?.residence !== undefined ? req.body.residence : null;
    const favourite = Number.isInteger(req.body?.favourite) && req.body?.favourite>-1 && req.body?.favourite<categorie.length? req.body.favourite : null;
    const user=await User.findByPk(req.user.id,{attributes:["id","birthDate","residence","favourite"]});//.then(resolve, reject){};
    if (!user) {
      return res.status(500).json({ error:"couldn't find row to update" })
    }
    if(birthDate){user.birthDate=birthDate}
    if(residence){user.residence=residence}
    if(favourite!=null){user.favourite=categorie[favourite]}
    await user.save();
    return res.status(200).json({ result:"done" })
  }catch(err){
    next(err);
  }
});
//il client mette nei campi non modificati gli stessi valori 
app.put("/AreaPersonale/modifyMission", requireAuth, async (req, res, next) => {
   try {
    const missionId=typeof req.body?.missionId === "number"? req.body.missionId : throwError("missionId is not defined");
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });
    const { title, description, points, category, objectives, timed, timeLimit, placeLat, placeLng, conditions, error } =
      validateMissionInfo(req.body);
    if (error) return res.status(400).json({ error });
    const [affected]=await Mission.update({ title:title, description:description,points:points, category:category, objectives:objectives, 
      timed:timed, timeLimit:timeLimit, placeLat:placeLat, placeLng:placeLng, conditions:conditions},
      {where: {id: missionId,creator:req.user.id}});
    if(affected===0){ return res.status(404).json({ error:"missione non esiste" });}
    return res.status(200).json({ result:"done" });
  } catch (err) {
    next(err);
  }
});
//usata per prendere le imformazioni per modifyMission
app.get("/AreaPersonale/getMission", requireAuth, async (req, res, next) => {
   try {
    const missionId=parseInt(req.query?.missionId, 10)
    //const relatedAnswer=req.query?.answer === 'true';
    if (!Number.isInteger(missionId)) return res.status(400).json({ error: "missionId non valido." });
    const found=await Mission.findByPk(missionId,{attributes: {exclude: ['createdAt','updatedAt']}});
    if (!found) return res.status(404).json({ error: "missione non trovata." });
    if(found.creator!=req.user.id)return res.status(400).json({ error: "missione non valida." });
    /*let answer;
    if(relatedAnswer){
      answer=await Answer.findOne({where:{userId:req.user.id,answerOf:missionId}})
    }*/
    return res.status(200).json({found});
  } catch (err) {
    next(err);
  }
});
//usata per prendere le imformazioni per changeInfo
app.get("/AreaPersonale/getInfo", requireAuth, async (req, res, next) => {
   try {
    const found=await User.findByPk(req.user.id,{attributes: {exclude: ['role','passwordHash','createdAt','updatedAt']}});
    if (!found) return res.status(500).json({ error: "utente non trovato." });
    return res.status(200).json(found);
  } catch (err) {
    next(err);
  }
});

// ---------- Gestione errori ----------
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.code === "LIMIT_FILE_SIZE" ? "File troppo grande (max 10 MB)." : "Upload non valido." });
  }
  if (err instanceof ValidationError){return res.status(400).json({ error: err.message });}
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "JSON non valido." });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Richiesta troppo grande." });
  }
  console.error(err);
  res.status(500).json({ error: "Errore interno del server." });
});

// ---------- Avvio ----------
async function start() {
  try {
    await sequelize.authenticate();   // verifica la connessione a PostgreSQL
    await sequelize.sync();           // crea la tabella Users se non esiste
    await sessionStore.sync();        // crea la tabella Sessions se non esiste
    const server = app.listen(PORT, () =>
      console.log(`Server in ascolto su http://localhost:${PORT}`)
    );

    // Chiusura pulita
    const shutdown = async () => {
      server.close(async () => {
        await sequelize.close();
        process.exit(0);
      });
      server.closeIdleConnections?.();                         
      setTimeout(() => server.closeAllConnections?.(), 3000).unref();
      setTimeout(() => process.exit(1), 10000).unref();         
    };
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
  } catch (err) {
    console.error("Impossibile avviare il server:", err.message);
    process.exit(1);
  }
}

await start();
