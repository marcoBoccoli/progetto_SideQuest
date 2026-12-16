'use strict'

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
    if (Number.isNaN(misdate.getTime()) || Number.isNaN(usdate.getTime()) || userinfo.birthDate==null) return false;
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
  if(conditions?.favourite){
    if(userinfo.favourite==null){return false;}
    if(categorie[conditions.favourite]!=userinfo.favourite){
      return false;
    }
  }
  return true;
}
export function checkConditions(conditions, userinfo,codew){
  let res=true;
  //console.log(conditions,userinfo,codew);
  res=checkCodeword(conditions,codew)&&checkBirthdate(conditions,userinfo)&&checkResidence(conditions,userinfo)
      &&checkFavourite(conditions,userinfo);
  //console.log(res);
  return res;
}