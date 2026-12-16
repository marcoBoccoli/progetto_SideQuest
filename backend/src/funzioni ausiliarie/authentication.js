'use strict'
import { User } from "../server";

export async function requireAuth(req, res, next) {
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

function requireRole(...consentiti) {
  return (req, res, next) => {
    if (!consentiti.includes(req.user?.role)) {
      return res.status(403).json({ error: "Permesso negato." });
    }
    next();
  };
}

export const requireAdmin = requireRole("admin");