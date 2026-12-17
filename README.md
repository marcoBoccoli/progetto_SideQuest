# SideQuest

Backend di un'applicazione di missioni "Side quest". Gli utenti creano missioni, le accettano se rispettano le condizioni richieste, inviano una risposta con foto e/testo testo, e il creatore della missione la approva assegnando punti o la rifiuta .

Il server espone un'API REST in JSON, con autenticazione tramite sessioni lato server salvate su PostgreSQL.

## Indice

1. [Prerequisiti](#prerequisiti)
2. [Installazione](#installazione)
3. [Configurazione](#configurazione)
4. [Avvio e arresto](#avvio-e-arresto)
5. [Dati dimostrativi e credenziali di test](#dati-dimostrativi-e-credenziali-di-test)
6. [Funzionalità principali](#funzionalità-principali)
7. [API principali](#api-principali)
8. [Tecnologie](#tecnologie)
9. [Note e limiti noti](#note-e-limiti-noti)


## Prerequisiti

- **Node.js 22 o successivo** (richiesto da `connect-session-sequelize` 8). Controlla con `node -v`.
- **npm** (incluso con Node.js).
- **PostgreSQL** in esecuzione in locale (porta 5432 di default) e un utente con permessi per creare tabelle.
- Facoltativo: **VS Code** con l'estensione **REST Client** per provare le rotte con i file `.http`.

## Installazione

```bash
git clone https://github.com/marcoBoccoli/progetto_SideQuest.git
cd progetto_SideQuest
npm install
```

Crea il database vuoto (le tabelle vengono create dal server al primo avvio):

```bash
psql -U postgres -c "CREATE DATABASE \"SideQuest\";"
```

In alternativa, crealo da pgAdmin con il nome `SideQuest`.

## Configurazione

Nella cartella principale del progetto (la stessa di `package.json`) crea un file `.env`:

```
DATABASE_URL=postgres://postgres:LA_TUA_PASSWORD@localhost:5432/SideQuest
SESSION_SECRET=una-stringa-casuale-di-almeno-32-caratteri
PORT=....
DB_SSL=....
NODE_ENV=....
```

| Variabile       | Obbligatoria | Descrizione                                                           |
| `DATABASE_URL`  | Sì           | Stringa di connessione a PostgreSQL                                   |
| `SESSION_SECRET`| Sì           | Segreto per firmare i cookie di sessione, almeno 32 caratteri         |
| `PORT`          | No           | Porta del server (valore di default: 3000)                            |
| `DB_SSL`        | No           | Metti `true` per database ospitati che richiedono SSL                 |
| `NODE_ENV`      | No           | Con `production` il cookie di sessione diventa `secure` (serve HTTPS) |

Per generare un segreto casuale:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Il file `.env` contiene dati riservati: non va mai aggiunto al repository. Nel `.gitignore` devono comparire:

```
.env
uploads/
node_modules/
```

## Avvio e arresto

```bash
npm start
```

Il server parte su `http://localhost:3000` (o sulla porta indicata in `PORT`). Al primo avvio crea le tabelle `Users`, `Missions`, `Answers`, `Notifications` e `Sessions`.

Le immagini delle risposte vengono salvate nella cartella `uploads/`, creata automaticamente rispetto alla cartella da cui avvii il server.

Per spegnere il server premi `Ctrl + C`: chiude le connessioni aperte e il database in modo ordinato.

## Dati dimostrativi e credenziali di test

Il progetto non contiene un database precompilato: gli utenti di prova si creano con i passaggi sotto. Gli esempi sono per l'estensione REST Client di VS Code, in un file `demo.http`, ma si adattano a qualsiasi client HTTP.

**Credenziali di test** (vengono create dai passaggi 1, 2 e 3):

| Ruolo                         | Username | Password        |
| Amministratore                | `admin`  | `AdminTest123`  |
| Utente (creatore di missioni) | `mario`  | `PasswordTest1` |
| Utente (partecipante)         | `giulia` | `PasswordTest2` |

La password deve avere tra 8 e 128 caratteri.

> **Limite di tentativi:** `/register` e `/login` accettano al massimo 10 richieste ogni 15 minuti per indirizzo IP. Se lo superi durante le prove, aspetta o riavvia il server.

**1. Crea l'amministratore.** Registra l'utente e poi promuovilo dal database (non esiste una rotta pubblica per creare amministratori):

```http
@base = http://localhost:3000

### Registra admin
POST {{base}}/register
Content-Type: application/json

{ "username": "admin", "password": "AdminTest123" }

### Esci
POST {{base}}/logout
```

```bash
psql -U postgres -d SideQuest -c "UPDATE \"Users\" SET role = 'admin' WHERE username = 'admin';"
```

**2. Crea l'utente `mario` e due missioni.** 
Le categorie si indicano con un indice: `0` Quiz, `1` Cultura locale, `2` Cibo, `3` Fuori casa, `4` Animali, `5` Piante, `6` Arte. I punti vanno da 1 a 100.

```http

### Registra mario
POST {{base}}/register
Content-Type: application/json

{ "username": "mario", "password": "PasswordTest1" }

### Missione senza condizioni
POST {{base}}/Missions/createNew
Content-Type: application/json

{
  "title": "Assaggia un piatto tipico",
  "description": "Prova un piatto della cucina locale e fotografalo",
  "points": 20,
  "category": 2,
  "objectives": [{ "text": "Fotografa il piatto" }],
  "timed": false,
  "timeLimit": null,
  "placeLat": 40.85,
  "placeLng": 14.27,
  "conditions": {},
}

### Missione con parola in codice
POST {{base}}/Missions/createNew
Content-Type: application/json

{
  "title": "Trova la statua",
  "description": "Scatta una foto alla statua nella piazza",
  "points": 10,
  "category": 1,
  "objectives": [{ "text": "Foto della statua" }],
  "timed": true,
  "timeLimit": 2028-12-22 01:00:00+01,
  "placeLat": 40.84,
  "placeLng": 14.25,
  "conditions": { "codeword": "napoli","birthDate":"1999-01-08","when":"+","residence":"Terzigno","inside":true,"favourite":"3"},
}

### Esci
POST {{base}}/logout
```

Con il database vuoto, le due missioni avranno `id` 1 e 2.

**3. Crea l'utente `giulia`, accetta una missione e invia una risposta.**

```http
### Registra giulia
POST {{base}}/register
Content-Type: application/json

{ "username": "giulia", "password": "PasswordTest2" }

### Cerca le missioni (-1 = tutte le categorie)
GET {{base}}/Missioni/search?wantedCat=-1

### Accetta la missione 1
PUT {{base}}/Missioni/accept
Content-Type: application/json

{ "missionId": 1, "userword": "" }

### Invia la risposta (immagine e testo)
POST {{base}}/AreaPersonale/sendAnswer/1
Content-Type: multipart/form-data; boundary=SideQuestBoundary

--SideQuestBoundary
Content-Disposition: form-data; name="text"

Ecco la mia pastiera!
--SideQuestBoundary
Content-Disposition: form-data; name="image"; filename="foto.jpg"
Content-Type: image/jpeg

< ./foto.jpg
--SideQuestBoundary--

### Esci
POST {{base}}/logout
```

Sostituisci `./foto.jpg` con il percorso di un'immagine reale (massimo 10 MB). La risposta contiene l'`id` della risposta creata.

**4. Controlla e approva come `mario`.** Effettua il login con `mario` e usa l'`id` della risposta ricevuta al passo precedente (qui `1`):

```http
### Login
POST {{base}}/login
Content-Type: application/json

{ "username": "mario", "password": "PasswordTest1" }

### Risposte ricevute per la missione 1
GET {{base}}/AreaPersonale/missioniCreate/1

### Approva la risposta (assegna i punti a giulia)
PUT {{base}}/AreaPersonale/missioniCreate/1/accept

### Notifiche
GET {{base}}/AreaPersonale/getNotif
```

Per vedere il risultato accedi come `giulia` e leggi le sue notifiche con la stessa richiesta `getNotif`.

## Funzionalità principali

**Account e sessioni**
- Registrazione con username, password e dati facoltativi (data di nascita, residenza, categoria preferita).
- Login e logout con sessione lato server (scade dopo un'ora di inattività).
- Limite ai tentativi su registrazione e login.

**Missioni**
- Creazione di missioni con titolo, descrizione, categoria, punti, obiettivi, luogo (latitudine e longitudine) ed eventuale scadenza.
- Ricerca delle missioni create da altri utenti, con filtro per categoria.
- **Condizioni di partecipazione** opzionali: parola in codice, data di nascita (prima o dopo una data), residenza (dentro o fuori da un luogo) e categoria preferita. La parola in codice non viene mai restituita ai partecipanti: il client vede solo che esiste.
- Modifica delle proprie missioni.

**Svolgimento**
- Accettazione di una missione, se l'utente soddisfa le condizioni e non l'ha già accettata.
- Invio di una risposta con immagine e testo (fino a 1000 caratteri).
- Il creatore approva o rifiuta la risposta: l'approvazione assegna i punti al partecipante.
- Abbandono di una missione accettata.

**Area personale**
- Missioni create, con le risposte ricevute.
- Missioni accettate, con il relativo stato.
- Modifica dei dati del profilo.
- Statistiche (missioni accettate, completate e fallite) e punti accumulati.

**Notifiche**
- Salvate nel database e consultabili dall'utente (le ultime 50), con possibilità di eliminarle.

**Amministrazione**
- Ruoli `user` e `admin`, verificati nel backend a ogni richiesta.
- L'amministratore può eliminare missioni, risposte e utenti e inviare notifiche agli utenti.

## API principali

Tutte le rotte accettano e restituiscono JSON, tranne l'invio della risposta (`multipart/form-data`). Le rotte con accesso "Login" richiedono il cookie di sessione `sid`, impostato da `/register` e `/login`.
/AreaPersonale/getInfo
| Metodo | Percorso | Accesso | Descrizione |
| POST   | `/register`                                      | Pubblico | Registra un utente e avvia la sessione                           |
| POST   | `/login`                                         | Pubblico | Accesso con username e password                                  |
| GET    | `/search?wantedCat=&page=`                       | Pubblico | Missioni di tutti gli utenti; `-1` per tutte le categorie        |
| POST   | `/logout`                                        | Login    | Termina la sessione                                              |
| GET    | `/Welcome`                                       | Login    | Dati dell'utente corrente /////                                  |
| GET    | `/Missioni/search?wantedCat=&page=`              | Login    | Missioni di altri utenti; `-1` per tutte le categorie            |
| POST   | `/Missions/createNew`                            | Login    | Crea una missione                                                |
| PUT    | `/Missioni/accept`                               | Login    | Accetta una missione (`missionId`, `userword`)                   |
| DELETE | `/AreaPersonale/missioniAccettate/abandon`       | Login    | Abbandona una missione accettata                                 |
| GET    | `/AreaPersonale/missioniAccettate?page=`         | Login    | Missioni accettate e relativi stati                              |
| GET    | `/AreaPersonale/missioniCreate?page=`            | Login    | Missioni create dall'utente                                      |
| GET    | `/AreaPersonale/missioniCreate/:missionId?page=` | Login    | Risposte ricevute per una propria missione                       |
| GET    | `/AreaPersonale/getMission?missionId=&answer=`   | Login    | Dettaglio di una missione, può restituire la risposta associata  |
| GET    | `/AreaPersonale/getInfo`                         | Login    | Informazioni personali dell'utente                               |
| DELETE | `/AreaPersonale/deleteMission?missionId=`        | Login    | Cancella la missione con l'id dato                               |
| PUT    | `/AreaPersonale/modifyMission`                   | Login    | Modifica le informazioni di una propria missione                 |
| POST   | `/AreaPersonale/sendAnswer/:missionId`           | Login    | Invia una risposta (campi `image` e `text`)                      |
| PUT    | `/AreaPersonale/missioniCreate/:answerId/accept` | Login    | Approva una risposta e assegna i punti                           |
| PUT    | `/AreaPersonale/missioniCreate/:answerId/reject` | Login    | Rifiuta una risposta                                             |
| PUT    | `/AreaPersonale/changeInfo`                      | Login    | Modifica i dati del proprio profilo                              |
| GET    | `/AreaPersonale/getNotif?page=`                  | Login    | 50 notifiche con paginazione                                     |
| DELETE | `/AreaPersonale/deleteNotif?notifId=`            | Login    | Elimina una notifica                                             |
| DELETE | `/Admin/deleteMission?missionId=`                | Admin    | Elimina una missione                                             |
| DELETE | `/Admin/deleteAnswer?answerId=`                  | Admin    | Elimina una risposta                                             |
| DELETE | `/Admin/deleteUser?userId=`                      | Admin    | Elimina un utente                                                |
| GET    | `/Admin/getMissions?title=&page=`                | Admin    | Ritorna una lista di missioni o una missione dato un titolo      |
| GET    | `/Admin/getAnswers?missionId=&page=`             | Admin    | Ritorna una lista di risposte o una risposta dato id di missione |
| GET    | `/Admin/getUsers?user=&page=`                    | Admin    | Ritorna una lista di utenti o un utente dato un username         |
| POST   | `/Admin/notifyUser`                              | Admin    | Invia una notifica (`userId`, `message`)                         |

**Codici di risposta più comuni:** `200` e `201` successo, `400` dati non validi, `401` non autenticato, `403` permesso negato, `404` risorsa non trovata, `409` duplicato, `413` richiesta troppo grande, `429` troppi tentativi, `500` errore interno.

## Tecnologie

| Tecnologia                                      | Ruolo                                                  |
| Node.js (moduli ES)                             | Ambiente di esecuzione                                 |
| Express 5                                       | Server web e routing                                   |
| PostgreSQL                                      | Database relazionale                                   |
| Sequelize + `pg` + `pg-hstore`                  | ORM e driver per PostgreSQL                            |
| `express-session` + `connect-session-sequelize` | Sessioni lato server, salvate nella tabella `Sessions` |
| `bcryptjs`                                      | Hash delle password                                    |
| `multer`                                        | Upload delle immagini delle risposte                   |
| `express-rate-limit`                            | Limite ai tentativi su registrazione e login           |
| `dotenv`                                        | Lettura delle variabili d'ambiente da file `.env`      |
| Visual Studio Code e GitHub                     | Sviluppo e versionamento                               |

Scelte principali:
- **Sessioni lato server** invece dei JWT: il logout invalida subito la sessione e il ruolo dell'utente viene riletto dal database a ogni richiesta, quindi un cambio di permessi ha effetto immediato.
- **Sequelize** per modellare utenti, missioni, risposte e notifiche, con le associazioni gestite dall'ORM. Per aggiornamenti atomici su campi JSONB (`accepted`, `stats`) si usano query SQL dirette.
- **Password in hash** con bcrypt. Il cookie di sessione è `httpOnly` e `sameSite: strict`, e `secure` in produzione.

## Note e limiti noti

- Le tabelle sono create e aggiornate con `sequelize.sync({ alter: true })`: va bene in sviluppo, ma in produzione conviene usare le migrazioni.///////////
- Le immagini sono salvate in `uploads/` e il loro nome sul disco è registrato nella tabella `Answers`. Al momento non esiste una rotta per scaricarle.
- Il server non serve file statici: il frontend va servito a parte.
- Se il cookie di sessione è `secure` (`NODE_ENV=production`), il sito deve essere servito in HTTPS.
