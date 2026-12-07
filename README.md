# Recruiting

One website for the whole driver-recruiting pipeline: leads from Indeed (through the **Indeed Match Rotator** Chrome extension) and from anywhere else, follow-ups, onboarding, trucks, and what each recruiter did.

## What is in it

- **Leads.** Every driver in one list, across every Chrome profile and Indeed account. Filter by status, recruiter, source, follow-ups due, or leads going cold. Each lead has a page with notes, a contact log (calls, texts, emails), a follow-up date, tags, the Indeed conversation and its history.
- **Recruiter accounts.** An admin creates an account for each recruiter. Each lead belongs to one recruiter; admins can move leads, and a recruiter can take a lead nobody has.
- **Leads from other sources.** Recruiters add leads by hand and must say where each came from (Facebook, referral and so on). Someone already in the list is not added twice.
- **Onboarding.** Start onboarding on a lead and it gets a checklist (Telegram group, Amazon Relay, insurance, MVR, truck, arrival, ELD, accounting). The Onboarding page shows every driver being set up, one row per driver and one column per step. The checklist is edited under Settings.
- **Driver type, experience and their truck.** Adding a lead starts with the driver type: company driver or owner operator. Each lead has years with a CDL-A and what they drove; an owner operator also has their truck's year, make and model. When the Chrome extension learns the truck in a chat ("2019 Freightliner Cascadia"), it fills these in.
- **Active drivers.** Every hired driver who has not left: company, truck, CDL and medical card expiry dates, working period (weeks out, days home), and when their current stretch on the road began, with the date they are due home. Dates turn yellow 30 days before they expire and red once expired; the dashboard counts them. Only expiry dates are kept, never license numbers. A driver who leaves is marked as left (their fleet truck is freed) and can be made active again.
- **Working period.** How long a driver will stay out before going home, and how many days at home, asked when the lead is added.
- **Companies.** The carriers drivers are dispatched for. Each company has its own page with its trucks and drivers. Every truck belongs to one company, and a driver works for one company: giving a driver a company's truck during onboarding sets the driver's company too. The company shows as a colored tag next to the driver's name, in the lead list, on the onboarding board and on the trucks list.
- **Trucks.** Which trucks are empty, which have a driver, which are out of service. A truck gets its driver on the driver's onboarding card.
- **Team.** For each person: when they were first and last seen, time on the site and active time, clicks, leads opened, notes, calls, leads added, leads moved forward, drivers hired, follow-ups due. Each person has a page with time by hour or by day, sign-ins, and a list of everything they did.
- **Working hours and days off.** An admin sets the team's working week under Settings (days, start and end times), and can give one person different hours on their page. A working day counts as worked when the person was active on the site for at least the minimum set there (30 minutes to start with); a working day without that counts as a day off. Starting later than the start time plus the allowed minutes is a late start. An admin can approve a day off (vacation, sick day), which is counted apart. Admins have no working hours unless given their own.
- **Monthly report.** Each person's page opens with a month: working days worked, days off, approved days off, extra days, late starts, days they left early, active time (in total, per day worked, and the share inside working hours), and the work done (calls, notes, leads added, leads moved forward, onboardings, hires). A calendar shows every day; click a day for its details. Earlier months are one click away, and the report prints.
- **Dashboard.** What needs attention today (follow-ups due, leads with no recruiter, leads going cold, late arrivals, stuck onboardings, empty trucks), the pipeline, where leads came from, and the latest activity. Recruiters get their own "My day" with a call list.
- **The admin's side menu** is in groups by job: Dashboard; Driver recruiting (Leads, Onboarding, Facebook, Recruiter badges); Fleet (Active drivers, Trucks, Shift desk, Road cases, Shop tickets, Telegram); Dispatch team (Training, Hiring); Knowledge; Company (Companies, Team); System (Settings, AI usage, Product map, Export leads), folded until opened. Each group folds, and the folds are remembered on that computer.
- **A dispatcher's side menu** follows the same names: My profile; Training (Daily training, Weekly duel, Reward shop); Fleet (Active drivers, Trucks, Road cases, Shop tickets, Telegram); Knowledge (Knowledge base, Add what you know, Shops & services, Driver journey); then My activity, Password and Sign out.
- **Most praised** (Training → Most praised, admin only): how many times each dispatcher was named by the others ("Who on the team worked hard today?" and thanks), for the last 7 days, the last 30 days and all time, with the number of different people it came from, how much praise he gave himself, and what was written. A mark shows when more than half of four or more came from one person. It is a count for the admin to read, not a score.
- **Dispatcher hiring.** One admin page (Dispatch team → Hiring) for hiring trainee dispatchers. Make an invitation and send its link or code on Telegram; each one works for one person and expires. The applicant opens it on a phone, with no account, and does seven short tasks from a dispatcher's day in about 25 minutes: correct a load sheet against the broker's rate confirmation, work out what two drivers mean, handle a silent print shop and a pickup time that does not work, take over a shift from the night chat, check whether two loads in a row are possible (with Google Maps), answer a driver, then use a supervisor's feedback in a new reply. Answers save as they type, the same link reopens the draft, and after submitting it is locked. The page lists applications best fit first: the site checks the load sheet and the lookups, the AI marks the written answers against a fixed weak / acceptable / strong guide, and any mark can be changed by hand. The score is 20% problem-solving, 20% context comprehension, 15% attention to detail, 15% proactivity and ownership, 10% prioritization, 10% learning from feedback, 5% English, 5% computer use; English and computer use also have a minimum of 50, and anyone under it is listed after everyone who passes. An answer that states a time or a status nobody gave is pointed out. The tasks, weights and guide are in `src/hire.js`. Statuses, private notes and a live-interview scorecard are on the same page. The AI never sees who the applicant is, and never decides: shortlisting and hiring are set by the admin. Only hashes of invitation links and codes are stored, so a link or code is shown once, when it is made.

## Who can do what

| | Recruiter | Admin |
|---|---|---|
| Work leads, notes, follow-ups, onboarding steps | Yes | Yes |
| Add leads, take an unassigned lead | Yes | Yes |
| See their own activity | Yes | Yes |
| See everyone's activity, move leads between recruiters | No | Yes |
| Create accounts, trucks, access keys; change settings | No | Yes |
| Export all leads, delete a driver | No | Yes |

Under **Settings → Who sees which leads** an admin can limit recruiters to their own leads plus unassigned ones.

## What is recorded about people who use the site

While someone is signed in, the site sends a small signal every 30 seconds: whether the page was on screen, whether the person clicked, typed or scrolled since the last signal, and how many clicks. From that it works out time on the site and active time. It also records sign-ins (time, browser, network address), pages opened, and every change made to a lead. It never records what is typed, and nothing outside this website.

The sign-in page tells people this, and each person can see their own numbers under **My activity**. In many places employees must be told about monitoring like this; check what applies to your team.

Days on the reports run from midnight to midnight in the team time zone (Settings). The activity log is kept for about 13 months.

Bank and routing numbers are never stored here. The "Bank details taken by accounting" step is a tick box only.

## Put it on Railway

1. In Railway, click **New Project → Deploy from GitHub repo** and pick this repository.
2. In the same project, click **New → Database → PostgreSQL**.
3. Open the web service → **Variables** and add:

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (pick it from the list Railway offers) |
   | `ADMIN_EMAIL` | your email; this becomes the first admin login |
   | `ADMIN_PASSWORD` | a password of at least 10 characters |
   | `ADMIN_NAME` | your name as it appears on notes (optional) |

4. Open **Settings → Networking → Generate Domain**. Your website address looks like `https://recruiting-production-xxxx.up.railway.app`.
5. Open the address and sign in. You can change your password under **Settings**. The admin variables are only used the first time; after that they can be removed.

Updating: push to the repository (or run `deploy.bat`) and Railway deploys the new version. The database is upgraded on start; nothing is lost.

## First setup after signing in

1. **Team → Add a person** for each recruiter. Give each person their password yourself.
2. **Trucks → Add truck** for each truck; fill in "Current driver" for trucks that already have one.
3. **Settings**: check the time zone, the lead sources and the onboarding checklist.
4. **Settings → Connect the Chrome extension**: create one key for each Chrome profile and choose which recruiter gets that profile's new leads.

## Connect the Chrome extension

For each Chrome profile:

1. On the website, go to **Settings → Connect the Chrome extension**, name the key after the profile, choose who gets its new leads, and click **Create key**. Copy it; it is shown only once.
2. In that Chrome profile, open the extension's side panel → **Settings → Shared database**, paste the website address and the key, and click **Connect**.

Every driver in that profile is uploaded right away, and changes are sent within seconds after that. Notes, follow-ups and statuses set on the website go back to the extension. The same driver seen from several accounts is matched by Indeed chat, phone, email, then name, so they show up once.

**Older drivers:** existing drivers are uploaded when you connect. To bring in a profile you don't use anymore, download a backup on its database page (**More → Download a backup**) and import it on the website under **Settings → Import a backup**.

## Run it on your computer

```
npm install
DATABASE_URL=postgres://… ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=… npm start
```

Then open http://localhost:3000. `npm test -- http://localhost:3000 you@example.com yourpassword` runs the API test against a server with an **empty** database.

### The three stages of dispatcher hiring

1. **Phone test** (the applicant's link, about 30 minutes): the dispatch tasks, a call shown once for 25 seconds and asked about two tasks later (memory), and a voice message in English that only the recruiter marks. Two background questions (how long they have used a computer, games) are shown to the recruiter and never scored.
2. **Computer test** (same link, about 8 minutes, on a computer with a keyboard and a mouse): opens when the recruiter sets the status to Shortlisted, Interview or Hired, and is taken once. Typing, copy and paste, mouse targets, finding a load on a 30-load board, comparing two lists, and giving out loads by a rule while drivers ask questions whose answers are in today's notes. Every applicant gets their own content, made from a number kept with the application, so shared answers do not help; the tasks are handed out only when the applicant presses Start, and every start is counted on the server with new content. One restart is allowed (a crash, a lost connection); after two starts the test is closed until the recruiter opens it again, and the recruiter sees how many starts there were. A retake the recruiter opens also gets new content. It has its own score (`src/hire2.js`), separate from the stage 1 score. The numbers are measured in the applicant's browser, so the recruiter marks whether it was taken in the office or at home.
3. **Face-to-face interview**: the scorecard on the applicant's page.

### Candidates register with the Telegram bot

The hiring page shows one link, `https://t.me/<the bot>?start=job`, to share in a job post. A plain /start offers an "Apply for the job" button; /job and /apply work too. The bot asks two things only, the full name and the phone number, and then sends the person their own link and code to the test. Everything else is asked on the website: the district of Tashkent they live in, IELTS band score and certificate (optional, a PDF or photo), and their own rating of their spoken English. The bot also confirms when they submit. When the recruiter sets the status to Shortlisted, the bot tells them five minutes later that they passed stage 1 and that the computer test is open; Not selected sends a polite, general no. Neither message has scores or reasons. During those five minutes the applicant's page shows "Send now" and "Don't send", and changing the status back cancels the message. Each message goes out once (`HIRE_TELL_DELAY_S` changes the delay). "Remind N unfinished" on the hiring page sends one bot message to everyone who registered through the bot, has not submitted stage 1, and whose link is still open. The message asks them to finish and to send /job if they lost the link. Anyone reminded in the last 20 hours is skipped. Whatever the applicant writes to the bot afterwards appears in a Telegram chat card on their page (with a notice to the admins), and the recruiter answers there; the bot sends it. IELTS and the self-rating are shown as background and are never part of a score. One registration per Telegram account; sending `/start job` again makes a new link and the old one stops working. Needs `TELEGRAM_BOT_TOKEN` and `PUBLIC_URL` (the address of this website). Code: `src/tg/hire.js`.

### Trying the dispatcher hiring page locally

`node scripts/hire-demo.js http://localhost:3000` (with `DATABASE_URL` pointing at a database on this computer) fills in demo applicants and prints demo links and codes: a fresh invitation, a saved draft, a locked submission, an expired and a cancelled one. It refuses a database that is not local. `node test/hire.js` checks the whole feature, including two submissions arriving at once. Nothing needs setting up for the live site: the two tables are made when the server starts. AI marking uses `ANTHROPIC_API_KEY` (the model can be changed with `HIRE_AI_MODEL`); without a key the page still works and the written answers are marked by hand.

## Privacy

Driver records include phone numbers, emails and driving history. The website requires a login for everything. Each Chrome profile uses its own access key, which an admin can revoke under **Settings**. Your Anthropic and Telegram keys stay in the extension and are never sent here.

## Dispatcher profile and daily training

A dispatcher lands on **My profile** (`#/me`): photo, level and XP, streak, badges, the last 14 days, the coach's
feedback, notebook pages and a share card (a picture of the level, to save or share from the phone).
**Daily training** (`#/daily`) is seven parts, 100 points a day (22 cases, 19 of them general): an attention-to-detail check (10), a memory check (10),
a case with the first move, the reason and a written message (40), three general questions about the day plus one
teammate named for good work (10), the audio note of the day, 3 to 10 minutes (15), a second recording of 30 seconds
to 3 minutes on what the dispatcher wants to improve and why (5), a photo of the notebook
page (5; a black or empty photo is refused: the page measures how light it is and how much it varies, and the
server checks the same limits; a photo that still is not a notebook page is removed by an admin with **Not a notebook page** on the dispatcher's profile, which takes its points back and tells the dispatcher), and 5 for finishing. Nothing asks for single loads or load numbers. Content and marking are in `src/train.js`, the routes in `src/api-train.js`, the pages in
`public/train.js` and `public/train.css`.

**The feedback box.** A dispatcher's profile opens with **Your feedback**: the coach's feedback after each training, the
coach's answer to what he said he wants to improve, and the manager's review. Each piece is **New** until he presses
**I read it and understand** (`train_fb_read`); read pieces fold under Earlier feedback, and a new piece comes in as new.
A training older than 7 days is not shown as new. An admin sees on the dispatcher's profile what was read and when, and
cannot mark it for him; a teammate never sees it. With `ANTHROPIC_API_KEY` and speech to text set, the recording about
what he wants to improve gets the AI coach's answer: two or three sentences and up to three things to try, on general
dispatch craft only (no company rules). It shows under the recording and in the box.

**Communication games and Two things at once.** The first game slot also rotates two communication games: *Fix the message* (a rough draft and three or four versions; pick the one that is calm, names the facts, asks one clear thing and says why; `FIX_MSGS` in `src/train.js`) and *Say it in one line* (a long call from a driver; the update for the broker in one sentence within a word limit, checked by the site, not by AI: the reason, the place, the new ETA and from level 3 the load ID must be there, and a miss says what is missing). The memory slot also has *Two things at once*: the pallet counts of one to three trucks kept in the head over 5 to 9 timed steps, each with a quick yes or no question; one quick miss is allowed, and a second try is for the counts only. They share the levels of their slot. Tests: `test/train-games3.js`.

**Book, pass or verify?** (first game slot, area Decisions): an Amazon load next to a truck (miles to the pickup, drive hours left, status, next commitment). The rules are the company's and are printed with the game: 50 mph, 20 minutes spare before a pickup and before the next commitment, $3.00 a loaded mile at least unless the driver's need is urgent, a truck at the shop is verified first; a known fact that rules the load out means pass, not verify. From level 3 the dispatcher also says which fact to verify; levels 4 and 5 have three loads and margins of minutes and cents. To change the rules, edit `bookit` in `src/train.js`.

**Games with levels.** The attention part rotates five games (Wrong driver, Rate confirmation check, Time zones, Count what
was asked, Follow the instruction) and the memory part three (What changed, Driver call, Number hold). Each of the two
parts has its own level per dispatcher, 1 to 5 (`train_skill`): three right at the first try in a row is one level up, two
misses in a row one level down, right on the second try neither. A harder level means more lines, less time and smaller
differences, and pays level minus 1 XP more when it is right at once (outside the 100 points of the day). The game and
its level are fixed when the day is first opened; days from before the levels read as they did. The levels show on the
dispatcher's profile under Progress. Count what was asked and Follow the instruction have one difficulty only.

- The streak counts working days only; an approved day off does not break it, and one missed working day a week is forgiven.
- With `ANTHROPIC_API_KEY` set, the AI reads the written answers at the end and writes the feedback
  (`TRAIN_AI_MODEL`, default `claude-sonnet-5-5`). Without it the site marks by the answers and the message is self-checked.
- **Shop tickets** (`#/tickets`) are the trucks' repair records in one list: who opened, closed and recorded the
  payment. Each earns a few XP (at most 30 a day).
- A case that states a company rule (pay on a cancelled load, the 2-hour window, the twist-lock photos) is held back
  until an admin approves that rule under **Dispatcher training**. The other cases teach general habits.
- The teammate a dispatcher names sees the note on their own profile; the recordings are heard by the dispatcher and admins only.
- **Recordings as text.** With `OPENAI_API_KEY` set, each recording is sent to OpenAI speech to text (`TRANSCRIBE_MODEL`,
  default `whisper-1`) right after it is saved, and Claude writes a short summary from the text (`TRAIN_VOICE_MODEL`,
  default `claude-haiku-5-5`): what was said, up to four points, and what needs the manager. The dispatcher and admins
  see it under the recording; admins see all of today's under **Dispatcher training**. Dispatchers are asked to speak
  English; a recording in another language is marked and the dispatcher gets a notice. Without the OpenAI key nothing
  is sent anywhere and the recordings are audio only. The code is `src/transcribe.js` and `voiceText` in `src/api-train.js`.
- **What the training AI costs** is on the **AI usage** page with everything else: the coach, the summaries, the
  knowledge base checks and speech to text each have their own line. Speech to text is counted in minutes of audio
  (price of `whisper-1` in the price table: per million seconds, 100 = $0.006 a minute). The daily cap and the monthly
  budget cover it, and **Recordings into text, minutes a day** limits it on its own. A recording held back by a limit
  stays as audio and is picked up later; one recording is written down at most 3 times a day however often it is replaced.
- **Dispatchers make their own account through the bot.** The **Dispatcher training** page shows an invitation link
  (`t.me/<bot>?start=team_<code>`). The bot asks the name and the email in a private chat, makes the account (or gives
  a login to the account it had already made from the driver groups) and sends the password there. The link never
  changes, and any older code still works. The bot also knows a dispatcher it met in the driver groups by his Telegram
  profile: he is let in from any link and asked only the email, and a dispatcher who already has a login is told which
  email it is. An admin can also press **Add a dispatcher**. The code is `src/tg/join.js`.
- **Reminders.** A dispatcher who works today and has not finished hears from the bot at the set times (default 14:00
  and 20:00, team time) and gets a notice on the website. Days off are skipped.
- **Weekly digest.** On Monday at 09:00 the admins get last week in one message: who trained, the averages, who was
  named by teammates, the "needs attention" lines from the audio notes, and what waits for a decision.
- **Empty recordings.** When almost nothing was said, the recording's points are taken back and wait until an admin
  listens and gives them or not (needs the text, so `OPENAI_API_KEY`).
- **The Dispatcher training page is in tabs**: Dispatchers, Last 30 days, Recordings, Duels, Rewards, Company rules and
  Set-up. Each tab loads only what it shows (`#/training?tab=setup` and so on). The Dispatchers tab has quick filters:
  not done today, never signed in, no login.
- **Last 30 days** on the Dispatcher training page: days trained, average, the last 7 days against the 7 before, and
  each skill in percent with the weakest one named.
- **Dispatchers approve each other's knowledge.** On **Build knowledge** a dispatcher sees what teammates wrote and
  presses **This is right**. When enough of them did (12, or the number set on the Dispatcher training page), the entry
  goes into use without an admin, the writer gets the approval XP and the admins get a notice. Nobody approves his own
  entry, and an admin can still approve or turn off any entry. A comment of 40 characters or more can also be voted
  **This is the right answer**. Each dispatcher has one vote per entry, for the answer or for one comment, and voting
  for one takes the vote back from the other. If a comment reaches the number first, its text becomes the answer and
  the entry goes into use. The old answer is kept under "other ways the team said it", and the comment's writer gets
  the approval XP. Checks: `test/kb-votes.js`.
- **Dispatchers with each other** (checks: `test/team-play.js`):
  - **A teammate's profile.** The names on the leaderboard open it: level, streak, badges, thanks and the approved
    knowledge entries. The scores, the recordings and the coach's words stay with the dispatcher and the admins.
  - **Thanks.** "Say thanks" on a teammate's profile, with the reason. It shows there with the name, gives the
    teammate +5 XP and counts as being named. Two a day, one per teammate.
  - **Comments on a waiting knowledge entry.** Teammates say what they do differently; the writer can improve the
    answer (the approvals then start again), and the admin sees the comments on the knowledge base page.
  - **The weekly duel** (`#/duel`). Every Monday the dispatchers with a login are paired (the job in
    `src/train-jobs.js`); each pair gets one general case. A dispatcher sees the other answer only after sending his
    own, then both see what the case teaches. +10 XP, no ranking. With an odd number one waits and is first next week.
    The admin reads the duels on the Dispatcher training page.
    When both answered, the AI reads the two answers (as A and B, without names) and names the stronger one:
    +15 XP for the winner, +5 each in a draw, with the reason, a mark out of 5 and one tip for each. Needs
    `ANTHROPIC_API_KEY`; without it nobody wins and the duel works as before. The model is `TRAIN_DUEL_MODEL`
    (default: the one of the daily feedback). Up to 3 tries; the background job picks up what was missed.
- **Habits** (checks: `test/habits.js`):
  - **Saved days.** Every 7 trainings in a row earn one saved day (three at most). A missed working day that the week
    does not already forgive uses one, and the streak goes on.
  - **A missed case comes back.** A wrong first move or a wrong reason puts the case on a list; it is the day's case
    again 3 days later, then 10, then 30, until both are right (+10 XP then).
  - **The weak skill of the week.** On Monday the lowest skill of the last 30 days becomes the focus. The profile shows
    it against this week's number; 10 points up in at least 3 trainings is +30 XP.
  - **Dispatcher of the week.** On Monday, from last week: 10 points a training, 15 a thanks, 20 an approved knowledge
    entry (at least 3 trainings). Shown above the leaderboard, +25 XP.
  - **"Almost there".** One message a day at most (11:00 to 20:00 team time), each target once: a level 30 XP away, a
    streak badge or a saved day one training away, a badge level one step away.
- **Like an app on a phone (dispatchers).** A bottom bar (Home, Training, Knowledge, Duel, More) with a dot on what
  waits, `public/manifest.webmanifest` and the icons in `public/img` so it can be put on the home screen and opens
  full screen, and small animations that are off when the phone asks for reduced motion.
  The profile is in four tabs (Today, Progress, Badges, Activity), a teammate's page in three (Thanks, Badges, Knowledge),
  the badge groups open on a tap, and the leaderboard shows the first five until asked.
- **Not a dispatcher** (checks: `test/not-dispatcher.js`). The bot sometimes takes a driver or a fleet owner in the driver
  groups for a dispatcher. On the Dispatcher training page an admin presses **Not a dispatcher** on that row: the account
  is switched off (no sign-in, out of the leaderboard, duels and team lists) and that Telegram account is no longer read
  as a dispatcher's. The Telegram link stays, so the bot does not make the account again. **Switched off** on the same
  page lists them, with **Dispatcher again** to undo.
- **On a computer** (1180 px and wider) a dispatcher's home page is two columns: the profile on the left, the reward shop
  and the leaderboard staying on the right. Weekly duel and Reward shop are in the side menu.
- **Badge pictures.** A badge can have its own five pictures, `public/img/badges/<badge id>-<level 1 to 5>.webp`. Make them
  from a generated picture on a plain dark background with `python tools/badge-art.py <picture> <badge id> <level>`
  (needs Pillow; a 4th number such as `9` closes a thin gap in the rim when the inside comes out see-through), then add
  the badge id to `ART` in `public/train.js`. A tap on the picture shows all five levels. All 16 badges have pictures.
  The 8 rare badges have one picture each, `rare-<id>.webp` (`RARE_ART`), cut the same way.
- **Drawn pictures.** `public/img/art` holds the other pictures, cut with the same tool: the ten level emblems
  (`level-1` to `level-10`), the seven parts of the day (`part-*`), the coin, the flame, the three medals, the trophy, the
  duel swords and the shop pictures. A reward gets its picture from the words in its name (`rewardPic` in
  `public/train.js`: lunch, coffee, day off, headphones, bonus; a gift card otherwise). The home-screen icon (`public/img/app-*.png`) is made from `app-icon.png`.
- **Moments** (checks: `test/wow.js`):
  - **Level up.** The first time the profile opens on a new level, a full screen says so (kept per browser).
  - **Your month.** In the first 10 days of a month the profile offers last month as a few tap-through screens
    (`#/story`): trainings, best day, the skill that moved most, thanks, knowledge. The bot tells about it on days 1 to 3.
  - **Your own words.** An "improve" recording 28 to 45 days old comes back on the profile with its date.
  - **Live line.** One line on the profile with what a teammate just did (`/api/train/live`).
  - **Rare badges.** Eight hidden badges, +15 XP each. Nobody is told how to earn them; the profile shows the found
    ones, how many dispatchers have each, and how many are still hidden.
  - **Reward shop** (`#/shop`). The admin adds rewards with a price and a monthly limit on the Dispatcher training
    page and marks each request given or refused. XP to spend = all XP earned minus requests not refused; spending
    never lowers the level. Tables `train_rewards`, `train_orders`, `train_secret`.
- **Audio is kept 15 days.** After that the sound is deleted; the text and the summary stay.
  Reminders, the digest and the clean-up are in `src/train-jobs.js` and run in the copy of the server that runs the bot.
- **Build knowledge** (`#/know`): a dispatcher answers a question the site asks, or writes an own question and answer.
  Each entry carries their name, gives 10 XP (5 entries a day) and waits under **Knowledge base > To approve** (the **Added by the team** filter shows only what dispatchers added); 15 XP more
  when an admin approves it. An entry that repeats an existing one is refused: by matching words, and with
  `ANTHROPIC_API_KEY` set also by the AI (`TRAIN_KB_MODEL`, default `claude-haiku-5-5`), which then also writes the
  questions from what the knowledge base lacks. Without the key the questions come from a fixed list in `src/train.js`.
- An admin sees every dispatcher under **Dispatcher training** (`#/training`). A dispatcher never sees another dispatcher's page; the leaderboard on the profile shows only name, photo, level, XP of the last 7 days and streak.

## Truck school

Short lessons about the truck for everyone on the team (`#/school`): 15 units, 66 lessons. It is voluntary. A lesson is read (simple text, with "Go deeper" for more), what a driver says on the phone and what to do, look (a diagram, the 3D truck, real photos of the parts), then five questions. Four right out of five passes it and gives 10 XP; a finished unit gives 20 more.

- The lessons are files in `content/truck/` (one JSON file per unit). In a file the first option of a question is the right one; the site shuffles the options for each person. To change a lesson, edit its file and deploy.
- Questions from passed lessons come back as reminders: two a day, sooner after a wrong answer and later after a right one (1, 3, 7, 14, 30 days). They show on the Truck school page and as a small extra step at the end of the daily training, 2 XP each.
- Anyone can add a real photo of a part. It shows to the others only after an admin approves it (Truck school → Photos to approve); an approved photo gives 5 XP.
- The 3D truck (`public/truck/model.html`) and its three.js files (`public/truck/vendor/`) are copies kept inside this site, so nothing is loaded from other servers.
- Admins see who passed what under Training → Truck school.
