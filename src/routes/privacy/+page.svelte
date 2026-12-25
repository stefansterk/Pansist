<script lang="ts">
	import { resolve } from '$app/paths';
	import Logo from '#lib/components/Logo.svelte';
</script>

<svelte:head><title>Privacyverklaring · Pansist</title></svelte:head>

<main class="doc">
	<a href={resolve('/meer')} class="back">‹ Terug</a>
	<Logo height={36} />
	<h1>Privacyverklaring</h1>
	<p class="sub">Laatst bijgewerkt: 25 december 2026</p>

	<p>Pansist helpt je huishouden met de voorraad, het weekmenu en de boodschappen. We bewaren zo weinig mogelijk over jou, en alleen wat nodig is om de app te laten werken.</p>

	<h2>Wie is verantwoordelijk?</h2>
	<p>Pansist is een kleinschalig project van een particulier. Vragen over je gegevens stuur je naar <a href="mailto:pansist.app@gmail.com">pansist.app@gmail.com</a>.</p>

	<h2>Welke gegevens bewaren we?</h2>
	<ul>
		<li><strong>Je e-mailadres</strong>, om je in te laten loggen met een code.</li>
		<li><strong>Je naam of bijnaam</strong>, zodat je huisgenoten zien wie wat doet.</li>
		<li><strong>De gegevens van je huishouden</strong>: de naam, wie er lid is, en later ook voorraad, gerechten, planning en boodschappen.</li>
		<li><strong>Technische gegevens van het inloggen</strong>, zoals wanneer je voor het laatst bent ingelogd.</li>
	</ul>
	<p>Allergieën en dieetwensen sla je, als je ze later wilt gebruiken, op bij het huishouden en niet bij een persoon. Je kiest zelf of je dat doet.</p>

	<h2>Waarvoor gebruiken we ze?</h2>
	<p>Alleen om de app te laten werken voor jou en je huishouden. We verkopen niets, tonen geen advertenties en gebruiken geen trackers of analysediensten. De app gebruikt geen cookies; je inlogsessie wordt alleen op je eigen apparaat bewaard.</p>

	<h2>Wie kan je gegevens zien?</h2>
	<ul>
		<li>De leden van je eigen huishouden zien je naam en de gegevens van het huishouden. Andere huishoudens zien niets van jullie.</li>
		<li>We gebruiken een paar diensten om de app te laten draaien:
			<ul>
				<li><strong>Supabase</strong> voor de database en het inloggen. De gegevens staan in een datacentrum in de EU (Stockholm).</li>
				<li><strong>Google (Gmail)</strong> om de inlogmails te versturen. Daarvoor gaat je e-mailadres via Google.</li>
				<li><strong>GitHub Pages</strong> om de app zelf aan te bieden. GitHub ziet daarbij, zoals elke website, je IP-adres. GitHub is een Amerikaans bedrijf.</li>
			</ul>
		</li>
	</ul>

	<h2>Hoe lang bewaren we ze?</h2>
	<p>Zolang je een account hebt. Verwijder je je account, dan verdwijnen je e-mailadres en je naam direct. Is jouw vertrek het laatste lid van een huishouden, dan wordt het hele huishouden met alle gegevens verwijderd.</p>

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
