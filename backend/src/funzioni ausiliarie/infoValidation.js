'use strict'
import {throwError} from "./varie"

export function validateMissionInfo(body) {
  try{
    const title = body?.title !== undefined ? body.title : throwError("title is not defined");
    const description = body?.description !== undefined ? body.description : throwError("description is not defined");
    const points= Number.isInteger(body.points) && body.points >= 1 && body.points <= 100 ? body.points : throwError("points is not defined");
    const category =  body?.category !== undefined && body?.category<categorie.length? categorie[body.category] : throwError("category is not defined");
    const objectives = body?.objectives !== undefined ? body.objectives : throwError("objectives is not defined");
    const timed = body?.timed !== undefined? body.timed : throwError("timed is not defined");
    const timeLimit = body?.timeLimit !== undefined ? body.timeLimit : throwError("timeLimit is not defined");
    const placeLat = body?.placeLat !== undefined ? body.placeLat : throwError("placeLat is not defined");
    const placeLng = body?.placeLng !== undefined ? body.placeLng : throwError("PlaceLng is not defined");
    const conditions = body?.conditions !== undefined ? body.conditions : throwError("conditions is not defined");
    return { title, description,points, category, objectives, timed, timeLimit, placeLat, placeLng, conditions};
  }catch(err){
    return { error:err.message };
  }
}

export function validateCredentials(body) {
  let username;
  let password;
  let birthDate=null;
  let residence=null;
  let favourite=null;
  try{
    username = typeof body?.username ==="string" ? body.username : throwError("email is not defined");
    password = typeof body?.password ==="string"? body?.password : throwError("password is not defined");
    birthDate = body?.birthDate !==undefined? body?.birthDate : null;
    residence = body?.residence !==undefined? body?.residence : null;
    favourite = body?.favourite !==undefined? body?.favourite : null;
  }catch(err){
    return { error: err.message };
  }
  
  if (username.length > 254) return { error: "username non valido." };
  if (password.length < 8 || password.length > 128) {
    return { error: "La password deve avere tra 8 e 128 caratteri." };
  } //questo controlli sono da spostare nel frontend
  return { username, password, birthDate, residence, favourite };
}