-- ============================================================
--  Clasament 🏆 — victoriile la Tabinet și Toci
--
--  CE FACE: adaugă DOUĂ COLOANE NOI în tabelul LoginUsers, care
--  numără victoriile (încep de la 0 pentru fiecare):
--    wins_tabinet  — jocuri de Tabinet câștigate
--    wins_toci     — jocuri de Toci câștigate (ambele moduri)
--  CE NU FACE: nu șterge și nu schimbă nimic din ce există deja
--  (victoriile de la celelalte jocuri rămân cum sunt).
--
--  CUM SE RULEAZĂ (o singură dată):
--    Supabase → proiectul tău → SQL Editor → New query
--    → lipești tot fișierul ăsta → Run
--  Se poate rula și de mai multe ori: dacă coloanele există, nu se întâmplă nimic.
-- ============================================================

alter table public."LoginUsers"
    add column if not exists wins_tabinet integer not null default 0;

alter table public."LoginUsers"
    add column if not exists wins_toci integer not null default 0;
