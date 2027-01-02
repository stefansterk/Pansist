<script lang="ts">
	import { resolve } from '$app/paths';
	import Logo from '#lib/components/Logo.svelte';
</script>

<svelte:head><title>Privacyverklaring · Pansist</title></svelte:head>

<main class="doc">
	<a href={resolve('/meer')} class="back">‹ Terug</a>
	<Logo height={36} />
	<h1>Privacyverklaring</h1>
	<p class="sub">Laatst bijgewerkt: 3 januari 2027</p>

	<p>Pansist helpt je huishouden met de voorraad, het weekmenu en de boodschappen. We bewaren zo weinig mogelijk over jou, en alleen wat nodig is om de app te laten werken.</p>

	<h2>Wie is verantwoordelijk?</h2>
	<p>Pansist is een kleinschalig project van een particulier. Vragen over je gegevens stuur je naar <a href="mailto:pansist.app@gmail.com">pansist.app@gmail.com</a>.</p>

	<h2>Welke gegevens bewaren we?</h2>
	<ul>
		<li><strong>Je e-mailadres</strong>, om je in te laten loggen met een code.</li>
		<li><strong>Je naam of bijnaam</strong>, zodat je huisgenoten zien wie wat doet.</li>
		<li><strong>De gegevens van je huishouden</strong>: de naam, wie er lid is, voorraad, gerechten, planning (ook wie kookt en wie mee-eet), sterren per persoon, boodschappen (ook wie ze haalde) en prijzen. Tijdens het koken ook wat je afvinkt en welke timers lopen, zodat dat op elk toestel gelijk is; dat wissen we na twee dagen. Aan jullie eigen aankopen van het afgelopen halfjaar ziet de app wat jullie vaak halen, om het op tijd voor te stellen.</li>
		<li><strong>Een geheime link of sleutel</strong>, alleen als je je agenda of je eigen AI koppelt.</li>
		<li><strong>Technische gegevens van het inloggen</strong>, zoals wanneer je voor het laatst bent ingelogd, en per apparaat de soort browser en het IP-adres. Je eigen apparaten bekijken en uitloggen kan bij Meer → Huishouden en account.</li>
	</ul>

	<h2>Leden zonder account en kinderen</h2>
	<p>Je kunt iemand toevoegen die niet zelf inlogt, bijvoorbeeld een kind. We bewaren dan alleen de naam die jij invult, en wanneer diegene mee-eet, kookt of boodschappen doet. Een voornaam of bijnaam is genoeg. Vraag de ander of dat goed is; voor je kinderen beslis je dat als ouder of verzorger zelf.</p>
	<p>De beheerder van het huishouden kan zo'n lid altijd verwijderen. Koppel je het lid later aan een account, dan hoort alles wat er al stond bij dat account.</p>

	<h2>Allergieën</h2>
	<p>Allergieën en wat jullie liever niet eten, vul je alleen in als je dat wilt. Ze staan bij het huishouden en niet bij een persoon. In een klein huishouden kan dat toch iets zeggen over iemands gezondheid; laat een reden of naam er daarom buiten. Je kunt ze op elk moment weghalen bij <strong>Meer → Koken, planning en allergieën</strong>.</p>

	<h2>Waarvoor gebruiken we ze?</h2>
	<p>Alleen om de app te laten werken voor jou en je huishouden. We verkopen niets, tonen geen advertenties en gebruiken geen trackers of analysediensten. De app gebruikt geen cookies. Je inlogsessie en een kopie van je voorraad, planning en lijst staan op je eigen apparaat, zodat de app ook zonder internet werkt.</p>

	<h2>Wie kan je gegevens zien?</h2>
	<ul>
		<li>De leden van je eigen huishouden zien je naam en de gegevens van het huishouden. Andere huishoudens zien niets van jullie, behalve producten en prijzen die jullie zelf delen (zie hieronder).</li>
		<li>Wie de rol <strong>alleen lijst</strong> heeft, zoals een oppas, krijgt in de app alleen de boodschappenlijst te zien en kan verder niets wijzigen. Omdat de lijst uit jullie planning en voorraad wordt berekend, haalt de app van diegene die gegevens wel op. Geef deze rol dus alleen aan iemand die je vertrouwt.</li>
		<li>Hoor je bij meer huishoudens, dan zien die niets van elkaar.</li>
		<li>We gebruiken een paar diensten om de app te laten draaien:
			<ul>
				<li><strong>Supabase</strong> voor de database en het inloggen. De gegevens staan in een datacentrum in de EU (Stockholm).</li>
				<li><strong>Google (Gmail)</strong> om de inlogmails te versturen. Daarvoor gaat je e-mailadres via Google.</li>
				<li><strong>Open Food Facts</strong> om producten op te zoeken. Je zoekwoord of de barcode gaat daarheen, met zoals bij elke website je IP-adres, maar zonder je naam. Stuur je zelf een product of foto in, dan wordt dat openbaar onder de naam van de app; zorg dat er geen personen op de foto staan.</li>
				<li><strong>GitHub Pages</strong> om de app zelf aan te bieden. GitHub ziet daarbij, zoals elke website, je IP-adres. GitHub is een Amerikaans bedrijf.</li>
			</ul>
		</li>
		<li>Alleen als jij dat aanzet:
			<ul>
				<li><strong>Producten delen</strong>: van producten die Open Food Facts niet kent, delen jullie dan de naam, het merk, de soort, de verpakking en de barcode met andere Pansist-huishoudens. Zij zien niet van wie het komt. Zet je het uit, dan verdwijnt alles wat jullie deelden.</li>
				<li><strong>Prijzen delen</strong>: van producten met een barcode zien andere huishoudens die ook delen dan de winkel, de prijs, de datum en of het een aanbieding of biologisch is. Gewone prijzen tot 60 dagen terug, aanbiedingen zolang ze gelden. Zij zien niet van wie een prijs komt, maar als er nog weinig huishoudens meedoen, is dat soms te raden. Alleen de beheerder van het huishouden zet dit aan of uit. Zet je het uit, dan zijn jullie prijzen meteen niet meer te zien.</li>
				<li><strong>Help de scanner verbeteren</strong>: gaat het lezen van een schaplabel mis en verbeter je het, of vul je het zelf in, dan bewaren we de foto van dat label, de winkel, wat de app las en wat het moest zijn. De maker van de app gebruikt dat alleen om de scanner te testen en te verbeteren, ook met hulp van AI. Zorg dat er geen personen op de foto staan. Iedereen zet dit voor zichzelf aan, en ziet in de scanner zijn eigen foto's en kan die verwijderen. Na 90 dagen verdwijnen ze vanzelf; zet je het uit, dan meteen. Zonder deze keuze verlaat geen foto van een schaplabel je telefoon.</li>
				<li><strong>Je agenda-app</strong> haalt met een geheime link op wat jullie eten, wie er kookt en hoeveel gasten er zijn. Wie die link heeft, kan dat zien. Je kunt hem intrekken bij Meer → Avondeten in je agenda. Pansist leest zelf geen agenda's.</li>
				<li><strong>Je eigen AI</strong> (zoals Claude of ChatGPT) kan met een persoonlijke sleutel jullie voorraad, restjes, gerechten, planning, boodschappenlijst, prijzen, aanbiedingen, namen en allergieën lezen, er dingen aan toevoegen, en gerechten, prijzen en aanbiedingen wijzigen of verwijderen. Wat de AI verandert, bewaren we 90 dagen (wie, wanneer, en hoe het ervoor en erna was), zodat jullie het kunnen nakijken en ongedaan maken. Wat die AI-dienst ermee doet, staat in hun eigen voorwaarden. Je kunt de sleutel intrekken bij Meer → Eigen AI koppelen. Pansist heeft zelf geen AI.</li>
			</ul>
		</li>
	</ul>

	<h2>Hoe lang bewaren we ze?</h2>
	<p>Zolang je een account hebt. Verwijder je je account, dan verdwijnen je e-mailadres en je naam direct. Ben je de laatste met een account in je huishouden, dan wordt het hele huishouden met alle gegevens verwijderd, ook de leden zonder account.</p>

	<h2>Jouw rechten</h2>
	<p>Je mag je gegevens inzien, laten aanpassen, downloaden en laten verwijderen. Veel kun je zelf in de app, onder <strong>Meer</strong>:</p>
	<ul>
		<li>je naam wijzigen;</li>
		<li>je gegevens downloaden;</li>
		<li>je huishouden verlaten;</li>
		<li>je account verwijderen.</li>
	</ul>
	<p>Lukt iets niet, mail ons dan. Ben je het niet eens met hoe we met je gegevens omgaan, dan kun je een klacht indienen bij de <a href="https://www.autoriteitpersoonsgegevens.nl" rel="noopener">Autoriteit Persoonsgegevens</a>.</p>

	<h2>Wijzigingen</h2>
	<p>Als deze verklaring verandert, zie je dat aan de datum bovenaan. Bij grote wijzigingen laten we het in de app weten.</p>
</main>

<style>
	.doc { max-width: 640px; margin: 0 auto; padding: calc(env(safe-area-inset-top) + 20px) 18px calc(var(--tabbar) + env(safe-area-inset-bottom) + 32px); }
	.doc h1 { margin-top: 16px; }
	.doc h2 { margin-top: 26px; font-size: 18px; }
	.doc p, .doc li { line-height: 1.6; }
	.doc ul { padding-left: 22px; }
	.back { display: inline-block; margin-bottom: 14px; text-decoration: none; font-weight: 600; }
</style>
