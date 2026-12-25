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
npm run dev            # gebruikt het echte Supabase-project
VITE_SUPABASE_URL=off npm run dev   # voorbeeldweergave zonder database
npm run dev
```

## GitHub Pages instellen (eenmalig)

1. Ga in de repository naar **Settings → Pages** en kies bij **Source** de optie **GitHub Actions**.
2. Het adres en de publieke sleutel van het Supabase-project staan in `src/lib/supabase.ts`. Beide zijn openbaar; de beveiliging zit in de regels van de database (Row Level Security). Wil je een ander project gebruiken, zet dan onder **Settings → Secrets and variables → Actions → Variables** de variabelen `SUPABASE_URL` en `SUPABASE_ANON_KEY`.

Elke push naar `main` bouwt en publiceert de site naar `https://stefansterk.github.io/Pansist/`.

## Supabase instellen (eenmalig)

1. Maak een nieuw project aan in de regio Europe (Frankfurt) of Europe (Ireland), voor de AVG.
2. Voer de bestanden in `supabase/migrations/` op volgorde uit in de **SQL Editor**. (Voor het project Pansist is dit al gedaan.)
3. Ga naar **Authentication → Sign In / Providers → Email**:
   - Zet Email aan en laat **Confirm email** aanstaan.
   - Stel de lengte van de eenmalige code (Email OTP Length) in op **6**.
4. Zet in **twee** sjablonen onder **Authentication → Emails** de code in plaats van een link: **Magic Link** (voor bestaande accounts) én **Confirm signup** (voor de eerste keer inloggen). Bijvoorbeeld:

   ```html
   <h2>Je inlogcode voor Pansist</h2>
   <p>Vul deze code in de app in:</p>
   <p style="font-size:28px;letter-spacing:6px"><strong>{{ .Token }}</strong></p>
   <p>De code is één uur geldig. Heb je niet geprobeerd in te loggen? Dan kun je deze e-mail negeren.</p>
   ```

5. Ga naar **Authentication → URL Configuration**: zet de Site URL op `https://stefansterk.github.io/Pansist/` en voeg bij Redirect URLs `https://stefansterk.github.io/Pansist/**` toe.
6. Stel voor betrouwbare e-mail later een eigen SMTP-dienst in onder **Authentication → Emails → SMTP Settings**. De ingebouwde mailer van Supabase verstuurt maar een paar e-mails per uur.

## Een huishouden laten aanmaken

Als beheerder maak je in de SQL Editor een aanmaaklink:

```sql
insert into household_create_links (note) values ('Familie Jansen') returning code;
```

Stuur daarna deze link: `https://stefansterk.github.io/Pansist/start?code=<code>`

De link werkt één keer en is 14 dagen geldig. Wie hem opent, maakt het huishouden aan en wordt daar beheerder van. Daarna nodigt het huishouden zelf zijn leden uit via **Meer → Iemand uitnodigen**.

---

© 2026 Pansist. Alle rechten voorbehouden.
