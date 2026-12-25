# Pansist

Voorraad, weekmenu en boodschappen voor je huishouden. Gebouwd met SvelteKit en TypeScript, gehost op GitHub Pages, met Supabase als database.

## Stand van zaken

Fase 1: de basis van de app.

- Inloggen met je e-mailadres en een code van 6 cijfers, zonder wachtwoord.
- Een huishouden aanmaken via een aanmaaklink van de beheerder.
- Leden uitnodigen met een link die één keer werkt en 7 dagen geldig is.
- Vijf tabbladen: Week, Lijst, Voorraad, Gerechten en Meer. De inhoud van de eerste vier volgt in latere fasen.
- Installeerbaar op je telefoon (PWA), met een licht en een donker thema.

Zolang er geen Supabase-project is gekoppeld, draait de app als voorbeeldweergave zonder gegevens.

## Lokaal draaien

```sh
npm install
cp .env.example .env   # vul de Supabase-gegevens in, of laat leeg voor de voorbeeldweergave
npm run dev
```

## GitHub Pages instellen (eenmalig)

1. Ga in de repository naar **Settings → Pages** en kies bij **Source** de optie **GitHub Actions**.
2. Zodra er een Supabase-project is, ga je naar **Settings → Secrets and variables → Actions → Variables** en voeg je twee variabelen toe:
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY` (de publishable key)

   Beide waarden zijn openbaar. De beveiliging zit in de regels van de database (Row Level Security).

Elke push naar `main` bouwt en publiceert de site naar `https://stefansterk.github.io/pansist/`.

## Supabase instellen (eenmalig)

1. Maak een nieuw project aan in de regio Europe (Frankfurt) of Europe (Ireland), voor de AVG.
2. Voer `supabase/migrations/20261225000000_fase1_huishoudens.sql` uit in de **SQL Editor**.
3. Ga naar **Authentication → Sign In / Providers → Email**:
   - Zet Email aan en laat **Confirm email** aanstaan.
   - Stel de lengte van de eenmalige code (Email OTP Length) in op **6**.
4. Ga naar **Authentication → Emails → Magic Link** en zet in het sjabloon de code in plaats van een link. Bijvoorbeeld:

   ```html
   <h2>Je inlogcode voor Pansist</h2>
   <p>Vul deze code in de app in:</p>
   <p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
   <p>De code is één uur geldig. Heb je niet geprobeerd in te loggen? Dan kun je deze e-mail negeren.</p>
   ```

5. Ga naar **Authentication → URL Configuration** en stel de Site URL in op `https://stefansterk.github.io/pansist/`.
6. Stel voor betrouwbare e-mail later een eigen SMTP-dienst in onder **Authentication → Emails → SMTP Settings**. De ingebouwde mailer van Supabase verstuurt maar een paar e-mails per uur.

## Een huishouden laten aanmaken

Als beheerder maak je in de SQL Editor een aanmaaklink:

```sql
insert into household_create_links (note) values ('Familie Jansen') returning code;
```

Stuur daarna deze link: `https://stefansterk.github.io/pansist/start?code=<code>`

De link werkt één keer en is 14 dagen geldig. Wie hem opent, maakt het huishouden aan en wordt daar beheerder van. Daarna nodigt het huishouden zelf zijn leden uit via **Meer → Iemand uitnodigen**.

---

© 2026 Pansist. Alle rechten voorbehouden.
