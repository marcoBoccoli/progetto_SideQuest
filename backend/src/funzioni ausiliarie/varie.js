'use strict'
import { sequelize,User,Notification } from "../server";

export class ValidationError extends Error {}
export function throwError(m) { throw new ValidationError(m); }//return res.status(401).json({ error: "Non autenticato." });
//la correttezza degli input è affidata al frontend

export async function abandon(userId,misToDelete,field){
  const userinfo=await User.findByPk(userId,{attributes:["id","accepted"]});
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
    { replacements: { missionId:misToDelete,userId: userId,delta:1,campo:field}, type: QueryTypes.UPDATE }
    );
    //if (aggiornati === 0) return { error: "duplicate" };
    return { result:"done" }
  }else{
    return {error:"void"};
  }
}
//le informazioni importanti arrivano non vuote, quelle sensibili arrivano criptate, le non importanti possono essere vuote, 
//la correttezza degli input è affidata al frontend

// Crea una nuova istanza di sessione per l'utente (previene il session fixation)
export function startSession(req, user) {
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
export function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((err) => (err ? reject(err) : resolve()));
  });
}
export async function sendNotifToDB(userId,message,status){
  status = Number.isFinite(status) ? Math.sign(status) : 0;
  await Notification.create({state:status,message:message,notifFor:userId});
}
// Middleware: richiede un utente autenticato e lo carica dal database
/* prende il token con res.cookies?.token, se c'è chiama jwt.verify passando
token e il segreto a res.user, ciò rende sub e email accessibili dal resto 
del codice dopo il middleware
*/
