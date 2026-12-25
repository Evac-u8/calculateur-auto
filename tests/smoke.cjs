const { chromium } = require('playwright');

const BASE = 'https://calculateurauto.ca';
const failures = [];
const checks = [];

function check(name, condition, detail = '') {
  checks.push({ name, passed: !!condition, detail });
  if (!condition) failures.push(name + (detail ? ': ' + detail : ''));
}

function normalized(text) {
  return (text || '').replace(/[\s\u00a0\u202f]/g, '').replace(/[^0-9,.-]/g, '');
}

async function waitForSite(request) {
  let lastError;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      const response = await request.get(BASE, { timeout: 15000 });
      if (response.ok()) return;
      lastError = new Error('HTTP ' + response.status());
    } catch (error) {
      lastError = error;
    }
    await new Promise(resolve => setTimeout(resolve, 15000));
  }
  throw lastError || new Error('Site unavailable');
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  try {
    await waitForSite(page.request);
    const response = await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
    check('Accueil HTTP 200', response && response.status() === 200);
    check('Titre présent', (await page.title()).includes('Calculateur Auto Québec'));

    const requiredSections = ['accueil','calculateur','express','budget','scenarios','faq','methodologie','glossaire','checklist','sources','comment-ca-marche','apropos','confidentialite','contact','conditions'];
    for (const id of requiredSections) {
      check('Section #' + id, await page.locator('#' + id).count() === 1);
    }

    const pages = [
      '/guides/','/cout-voiture-par-mois-quebec/','/cout-par-kilometre/',
      '/cout-voiture-electrique-vs-essence/','/cout-entretien-voiture/',
      '/methodologie-calculateur/','/faq-automobile/','/a-propos/',
      '/confidentialite/','/conditions-utilisation/','/ads.txt','/robots.txt','/sitemap.xml'
    ];
    for (const path of pages) {
      const res = await page.request.get(BASE + path, { timeout: 20000 });
      check('Page ' + path, res.status() === 200, 'HTTP ' + res.status());
      if (path.endsWith('/') && path !== '/guides/') {
        const html = await res.text();
        check('Code AdSense sur ' + path, html.includes('adsbygoogle.js?client=ca-pub-7169956671861717'));
      }
    }

    // Every main navigation item must activate its matching section.
    const navTargets = ['accueil','calculateur','express','guides','budget','scenarios','faq','methodologie','glossaire','checklist','sources','comment-ca-marche','apropos','contact'];
    for (const id of navTargets) {
      await page.locator('nav button[onclick*="' + id + '"]').click();
      check('Navigation vers #' + id, await page.locator('#' + id + '.page.active').count() === 1);
    }

    const adsTxt = await (await page.request.get(BASE + '/ads.txt')).text();
    check('ads.txt identifiant éditeur correct', adsTxt.includes('pub-7169956671861717'));
    check('Script AdSense présent', await page.locator('script[src*="adsbygoogle.js?client=ca-pub-7169956671861717"]').count() > 0);

    // Express: known input set must total $6,290 per year.
    await page.getByRole('button', { name: /Express/ }).first().click();
    await page.locator('#expressKm').fill('20000');
    await page.locator('#expressConso').fill('8.5');
    await page.locator('#expressPrixEssence').fill('1.70');
    await page.locator('#expressPaiement').fill('0');
    await page.locator('#expressAssurance').fill('1200');
    await page.locator('#expressEntretien').fill('1500');
    await page.locator('#expressPneus').fill('400');
    await page.locator('#expressRegistre').fill('300');
    await page.locator('#expressStationnement').fill('0');
    await page.locator('#expressAutres').fill('0');
    await page.getByRole('button', { name: /CALCULER MON COÛT EXPRESS/i }).click();
    const expressAnnual = normalized(await page.locator('#expressAnnuel').innerText());
    check('Calcul express annuel = 6 290 $', expressAnnual.includes('6290'), expressAnnual);

    // Detailed calculator: example documented in the methodology.
    await page.getByRole('button', { name: /Calculateur/ }).first().click();
    await page.locator('#anneeVehicule').fill('2021');
    await page.locator('#marqueVehicule').fill('Toyota');
    await page.locator('#modeleVehicule').fill('RAV4');
    await page.locator('#versionVehicule').fill('XLE AWD');
    await page.locator('#prixAchat').fill('30000');
    await page.locator('#valeurActuelle').fill('18000');
    await page.locator('#anneesPossession').fill('4');
    await page.locator('#kmActuel').fill('80000');
    await page.locator('#step1 button.next').click();
    await page.locator('#kmAnnuel').fill('20000');
    await page.locator('#consommation').fill('8.5');
    await page.locator('#prixEssence').fill('1.70');
    await page.locator('#miseFonds').fill('5000');
    await page.locator('#taux').fill('7.5');
    await page.locator('#duree').fill('5');
    await page.locator('#step2 button.next').click();
    await page.locator('#assurance').fill('1200');
    await page.locator('#permis').selectOption('50.23');
    await page.locator('#immatriculation').fill('217.41');
    await page.locator('#transport').fill('0');
    await page.locator('#entretien').fill('900');
    await page.locator('#pneus').fill('450');
    await page.locator('#reparations').fill('600');
    await page.locator('#stationnement').fill('0');
    await page.locator('#lavage').fill('120');
    await page.locator('#autres').fill('150');
    await page.locator('#step3 button.calculate').click();
    const detailedAnnual = normalized(await page.locator('#rAnnuel').innerText());
    check('Calcul détaillé proche de 10 589,02 $', detailedAnnual.includes('10589'), detailedAnnual);
    check('Résultat final visible', await page.locator('#step4.active').count() === 1);

    // Full electric calculation: 20,000 km × 18 kWh/100 km × $0.12 plus depreciation and permit.
    await page.getByRole('button', { name: /REFAIRE UN CALCUL/i }).click();
    await page.locator('#typeVehicule').selectOption({ label: 'Électrique' });
    check('Mode électrique sélectionnable', await page.locator('#energyElectricFields').evaluate(el => el.classList.contains('active')));
    await page.locator('#anneeVehicule').fill('2022');
    await page.locator('#marqueVehicule').fill('Tesla');
    await page.locator('#modeleVehicule').fill('Model 3');
    await page.locator('#prixAchat').fill('20000');
    await page.locator('#valeurActuelle').fill('15000');
    await page.locator('#anneesPossession').fill('3');
    await page.locator('#kmActuel').fill('40000');
    await page.locator('#step1 button.next').click();
    await page.locator('#kmAnnuel').fill('20000');
    await page.locator('#consommationElectrique').fill('18');
    await page.locator('#prixElectricite').fill('0.12');
    await page.locator('#autreElectricite').fill('0');
    await page.locator('#miseFonds').fill('20000');
    await page.locator('#taux').fill('0');
    await page.locator('#duree').fill('0');
    await page.locator('#step2 button.next').click();
    await page.locator('#assurance').fill('0');
    await page.locator('#permis').selectOption('50.23');
    await page.locator('#immatriculation').fill('0');
    await page.locator('#transport').fill('0');
    await page.locator('#entretien').fill('0');
    await page.locator('#pneus').fill('0');
    await page.locator('#reparations').fill('0');
    await page.locator('#stationnement').fill('0');
    await page.locator('#lavage').fill('0');
    await page.locator('#autres').fill('0');
    await page.locator('#step3 button.calculate').click();
    const electricAnnual = normalized(await page.locator('#rAnnuel').innerText());
    check('Calcul électrique proche de 2 148,90 $', electricAnnual.includes('2148,90'), electricAnnual);

    // Comparison must identify the lower annual cost.
    await page.locator('#comparaisonNom').fill('Honda CR-V');
    for (const [id, value] of Object.entries({
      comparaisonCarburant:'3000', comparaisonAssurance:'1000',
      comparaisonEntretien:'1000', comparaisonPneus:'400',
      comparaisonReparations:'500', comparaisonDepreciation:'3000',
      comparaisonInterets:'500', comparaisonAutres:'1000',
      comparaisonKm:'20000'
    })) await page.locator('#' + id).fill(value);
    await page.getByRole('button', { name: /COMPARER LES COÛTS/i }).click();
    check('Comparateur identifie le véhicule le moins cher', (await page.locator('#comparisonWinner').innerText()).includes('Tesla Model 3'));

    // Hybrid calculation combines fuel and electricity.
    await page.getByRole('button', { name: /REFAIRE UN CALCUL/i }).click();
    await page.locator('#typeVehicule').selectOption({ label: 'Hybride' });
    check('Mode hybride sélectionnable', await page.locator('#energyHybridFields').evaluate(el => el.classList.contains('active')));
    await page.locator('#anneeVehicule').fill('2022');
    await page.locator('#marqueVehicule').fill('Toyota');
    await page.locator('#modeleVehicule').fill('Prius rechargeable');
    await page.locator('#prixAchat').fill('20000');
    await page.locator('#valeurActuelle').fill('15000');
    await page.locator('#anneesPossession').fill('3');
    await page.locator('#kmActuel').fill('40000');
    await page.locator('#step1 button.next').click();
    await page.locator('#kmAnnuel').fill('20000');
    await page.locator('#consommation').fill('8');
    await page.locator('#prixEssence').fill('1.70');
    await page.locator('#consommationHybrideElectrique').fill('18');
    await page.locator('#prixElectriciteHybride').fill('0.12');
    await page.locator('#autreElectriciteHybride').fill('0');
    await page.locator('#autreCarburant').fill('0');
    await page.locator('#miseFonds').fill('20000');
    await page.locator('#taux').fill('0');
    await page.locator('#duree').fill('0');
    await page.locator('#step2 button.next').click();
    await page.locator('#assurance').fill('0');
    await page.locator('#permis').selectOption('50.23');
    await page.locator('#immatriculation').fill('0');
    await page.locator('#transport').fill('0');
    await page.locator('#entretien').fill('0');
    await page.locator('#pneus').fill('0');
    await page.locator('#reparations').fill('0');
    await page.locator('#stationnement').fill('0');
    await page.locator('#lavage').fill('0');
    await page.locator('#autres').fill('0');
    await page.locator('#step3 button.calculate').click();
    const hybridAnnual = normalized(await page.locator('#rAnnuel').innerText());
    check('Calcul hybride proche de 4 868,90 $', hybridAnnual.includes('4868,90'), hybridAnnual);

    // Responsive layout: no horizontal page overflow on phone and tablet widths.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('nav button[onclick*="accueil"]').click();
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    check('Affichage mobile sans débordement horizontal', !mobileOverflow);
    await page.locator('nav button[onclick*="calculateur"]').click();
    const mobileCalcOverflow = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1, documentWidth: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth, elements: [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > document.documentElement.clientWidth + 1).map(el => ({tag:el.tagName,id:el.id,className:typeof el.className==='string'?el.className:'',right:Math.round(el.getBoundingClientRect().right),width:Math.round(el.getBoundingClientRect().width)})).slice(0,20) }));
    check('Calculateur mobile sans débordement horizontal', !mobileCalcOverflow.overflow, JSON.stringify(mobileCalcOverflow));
    await page.setViewportSize({ width: 768, height: 900 });
    const tabletOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1);
    check('Affichage tablette sans débordement horizontal', !tabletOverflow);

    check('Aucune erreur JavaScript navigateur', pageErrors.length === 0, pageErrors.join(' | '));
  } finally {
    await browser.close();
  }

  for (const item of checks) {
    console.log((item.passed ? 'PASS ' : 'FAIL ') + item.name + (item.detail ? ' — ' + item.detail : ''));
  }
  console.log('RÉSULTAT: ' + checks.filter(x => x.passed).length + '/' + checks.length + ' vérifications réussies.');
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
})().catch(error => {
  console.error(error);
  process.exit(1);
});
