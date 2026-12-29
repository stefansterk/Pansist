# Pansist

Voorraad, weekmenu en boodschappen voor je huishouden. Gebouwd met SvelteKit en TypeScript, gehost op GitHub Pages, met Supabase als database.

## Stand van zaken

Alle zeven fasen zijn gebouwd.

- **Inloggen en huishouden**: inloggen met een code of link uit de mail, zonder wachtwoord. Huishoudens via een aanmaaklink van de beheerder, leden via een uitnodigingslink. Leden zonder account (zoals een kind) kunnen later aan een account worden gekoppeld. Eén account kan bij meerdere huishoudens horen; de app stuurt het gekozen huishouden mee als `x-household` en de database controleert het lidmaatschap. Rol "alleen lijst" voor bijvoorbeeld een oppas. Openstaande uitnodigingen intrekken en apparaten uitloggen.
- **Voorraad**: zoeken in Open Food Facts (met filter op winkel, biologisch, vegetarisch, plantaardig, glutenvrij en lactosevrij), barcode scannen (met vooraf, als je wilt, de winkel waar je het haalde: een uur onthouden, `src/lib/haul.ts`; daarna meteen de prijs daar en door naar het volgende product), houdbaarheid, restjes (ook zelf toe te voegen, uit de vriezer of gekregen), minimum, snelle voorraadcheck met alleen twijfelgevallen, "moet op", over datum (weggooien of +2 dagen), restjes in koelkast of vriezer, Nutri-Score. Producten kunnen elkaar vervangen (ander merk, biologische variant).
- **Gerechten**: importeren van een receptsite of zelf invullen, ingrediënten gekoppeld aan de voorraad, soort (avondeten, lunch, ontbijt, bakken), sterren, favorieten, kosten en Nutri-Score per portie. Eetlepels en theelepels tellen mee voor voorraad en boodschappen (1 el = 15 ml; bij producten in gram met `spoon_g`, `inProductUnit` in `src/lib/ingredients.ts`). Varianten: een ingrediënt kan alternatieven hebben (kip of tofu), per keer kies je er één.
- **Week**: voorstellen op basis van voorraad, houdbaarheid, favorieten, vega-dagen, allergieën en wat je lang niet at; afwisseling in basis en eiwit; volkoren als voorkeur; biologisch per gerecht; weekoverzicht vanaf vandaag of van ma t/m zo; week vullen; slepen of wisselen van dagen; ontbijt, lunch, bakken en overig erbij (ook meer op een dag); extra porties; wie kookt (ook in één keer verdelen) en wie eet mee; kookmodus; koken boekt af en vraagt naar restjes, en vraagt de volgende dag na als je het vergat; avondeten in je agenda (ICS).
- **Boodschappen**: lijst vult zichzelf voor de komende 1 tot 14 dagen, per winkel, met wie wat haalt, met winkelronde (wie is er aan het winkelen, wat is nieuw; de lijst blijft staan tot je afrondt), niet op voorraad → andere winkel, deels afvinken, filter voor vandaag of morgen, prijzen, aanbiedingen en goedkoper-elders, offline afvinken, aanbiedingen in één overzicht, bezorgwinkels (Picnic, Pieter Pot) met mandje, bezorging plannen (je kijkt eerst na wat er van andere winkels mee mag), aanvullen tot het minimum, melding voor de deadline en bezorgd.
- **Schaplabel scannen**: op de lijst bij een winkel. De telefoon leest zelf de naam, de prijs en de actie (`src/lib/ocr.ts` met PP-OCRv6 tiny en onnxruntime-web, `src/lib/shelfLabel.ts`), zoekt het product op de lijst en vinkt het na een tik af. Er gaat geen foto de telefoon af, tenzij iemand 'Help de scanner verbeteren' aanzet: dan komen alleen labels die misgaan in `scan_photos` (hooguit 200, 90 dagen). De modellen staan in `static/ocr` en worden pas opgehaald als iemand de scanner opent.
- **Eigen AI via MCP**: geen ingebouwde AI; elk lid maakt bij Meer → Eigen AI een persoonlijke sleutel en koppelt Claude, ChatGPT of een andere MCP-app. Server: `supabase/functions/mcp`, tools in `public.mcp_call`. De AI kan producten aanmaken en ingrediënten koppelen (`product_toevoegen`, `ingredient_koppelen`); streepjescodes worden op controlecijfer nagekeken en niet-opgegeven allergenen blijven onbekend. De AI kan gerechten ook bijwerken en verwijderen; verwijderde gerechten (ook via de app) blijven bewaard voor de eetgeschiedenis en zijn terug te zetten of definitief te wissen onderaan Gerechten. Met `aanbiedingen_bekijken`, `aanbiedingen_toevoegen` en `aanbieding_verwijderen` houdt de AI de aanbiedingen bij, met begindatum, voorwaarde (vanaf 2 stuks) en klantenkaart; hij maakt daarbij nooit zelf winkels of producten aan. Met `restjes_bekijken` en `restjes_toevoegen` kent hij de restjes, en `week_plannen` zet ze op een dag. Met `prijzen_opslaan` bewaart hij gewone prijzen van een kassabon, op de datum van de bon. Elke wijziging door de AI staat 90 dagen in `ai_changes` en is in de app ongedaan te maken (`undo_ai_change`). Tests: `npm test` (met Postgres in het geheugen, raakt productie niet).
- **Vraag je AI**: knop bij Week en Gerechten die een vraag klaarzet in je eigen AI-app; per persoon aan of uit te zetten bij Meer → Eigen AI.
- **App-beheer** (alleen de app-maker): gebruik van Supabase, statistieken en aanmaaklinks.
- **Plek van de knoppen**: zoeken, filteren, winkel kiezen, van week wisselen, terug en sluiten staan onderin, binnen bereik van de duim. Bij Meer → Plek van de knoppen kiest iedereen zelf onderaan of bovenaan, en links of rechts. Geldt per telefoon (`src/lib/controls.svelte.ts`, `Dock.svelte`).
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
4. Koppel eerst een eigen maildienst onder **Authentication → Emails → SMTP Settings**. Zonder eigen maildienst kun je de sjablonen niet aanpassen en gaat mail alleen naar leden van je Supabase-account. Plak daarna de inhoud van `supabase/templates/confirm-signup.html` in **Confirm signup** (onderwerp: `Je code voor Pansist`) en van `supabase/templates/magic-link.html` in **Magic Link** (onderwerp: `Je inlogcode voor Pansist`).

5. Ga naar **Authentication → URL Configuration**: zet de Site URL op `https://stefansterk.github.io/Pansist/` en voeg bij Redirect URLs `https://stefansterk.github.io/Pansist/**` toe.
6. Stel voor betrouwbare e-mail later een eigen SMTP-dienst in onder **Authentication → Emails → SMTP Settings**. De ingebouwde mailer van Supabase verstuurt maar een paar e-mails per uur.

## Extra inlogopties (allebei uit tot je ze aanzet)

- **Vingerafdruk of gezicht (passkey, bèta bij Supabase)**: zet in Supabase bij **Authentication → Passkeys** de optie aan, met Relying Party ID `stefansterk.github.io` en origin `https://stefansterk.github.io`. Maak daarna op GitHub bij **Settings → Secrets and variables → Actions → Variables** de variabele `PASSKEYS` met waarde `1`. Een passkey hoort bij het webadres: na een verhuizing naar een eigen domein moet iedereen hem opnieuw instellen.
- **Controle tegen robots**: maak bij Cloudflare een Turnstile-widget voor `stefansterk.github.io`. Zet op GitHub eerst de variabele `TURNSTILE_KEY` (de openbare Sitekey) en publiceer de app. Zet pas daarna in Supabase bij **Authentication → Bot and Abuse Protection** de controle aan met de geheime sleutel; andersom kan niemand meer inloggen. Noem Cloudflare daarna in de privacyverklaring.

## Bijdragen aan Open Food Facts (eenmalig)

**Prijzen delen** (staat uit; de beheerder zet het aan bij Meer → Huishouden): huishoudens die delen zien elkaars prijzen voor producten met dezelfde barcode bij dezelfde winkel, zonder te zien van wie. Er wordt niets gekopieerd, dus uitzetten werkt meteen. Een eigen prijs gaat altijd voor. De regels staan in `shared_prices()` en worden getest in `supabase/tests/prijzen_delen.test.mjs`.

Producten die Open Food Facts nog niet kent, kunnen leden na het scannen delen. Dat gaat via de functie `off-bijdragen` onder het Open Food Facts-account van Pansist; bestaande producten worden nooit overschreven en er gaan geen persoonsgegevens mee. Per huishouden maximaal 30 per dag.

1. Maak een account op [openfoodfacts.org](https://world.openfoodfacts.org).
2. Zet in Supabase onder **Edge Functions → Secrets**: `OFF_USER` (de gebruikersnaam) en `OFF_PASSWORD` (het wachtwoord).

## Een huishouden laten aanmaken

Als beheerder maak je in de SQL Editor een aanmaaklink:

```sql
insert into household_create_links (note) values ('Familie Jansen') returning code;
```

Stuur daarna deze link: `https://stefansterk.github.io/Pansist/start?code=<code>`

De link werkt één keer en is 14 dagen geldig. Wie hem opent, maakt het huishouden aan en wordt daar beheerder van. Daarna nodigt het huishouden zelf zijn leden uit via **Meer → Iemand uitnodigen**.

---

© 2026 Pansist. Alle rechten voorbehouden.
