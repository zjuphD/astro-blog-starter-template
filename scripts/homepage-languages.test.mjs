import assert from 'node:assert/strict';
import test from 'node:test';
import { unstable_dev } from 'wrangler';

// Exercise the public routes of the built Worker, including Astro middleware.
test('both homepage URLs serve the same release layout with their own language and content', async t => {
  const worker = await unstable_dev('dist/_worker.js/index.js', {
    config: 'wrangler.json', ip: '127.0.0.1', port: 0, local: true, persist: false,
    logLevel: 'error', experimental: { disableExperimentalWarning: true, watch: false },
  });
  t.after(() => worker.stop());

  for (const [path, language, headline] of [['/', 'zh-CN', '留给发现。'], ['/en', 'en', 'for discovery.']]) {
    const response = await worker.fetch(path);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-language'), language);
    const html = await response.text();
    assert.ok(html.includes('<html lang="' + language + '">'));
    assert.ok(html.includes('rel="canonical" href="https://bioseeki.com' + path + '"'));
    assert.ok(html.includes('src="/bioseeki/home-field.js"'));
    assert.doesNotMatch(html, /\/hero-loop-(?:light|dark)/);
    const [, json] = html.match(/id="__NUXT_DATA__"[^>]*>(.*?)<\/script>/s);
    const values = JSON.parse(json);
    const root = values[values[0][1]];
    const cache = values[values[root.data][1]];
    const content = values[cache['content:' + path]];
    const page = values[content.page];
    assert.equal(values[root.path], path);
    assert.equal(values[page.href], path);
    assert.ok(values.includes(headline));
    const english = language === 'en';
    const downloadPath = english ? '/download?lang=en' : '/download';
    const downloadLabel = english ? 'Download BioSeeki' : '下载 BioSeeki';
    const hero = values[page.blocks].map(i => values[i]).find(block => values[block._type] === 'homeHero');
    assert.equal(values[hero.buttonText], downloadLabel);
    assert.equal(values[values[hero.link].href], downloadPath);
    assert.doesNotMatch(html, /(?:当前|目前)提供 Mac Beta/);
    const pricingPath = language === 'en' ? '/pricing?lang=en' : '/pricing';
    assert.ok(values.includes(pricingPath));
    assert.ok(!values.includes('#pricing'));
    const guidePath = '/guides/custom-models' + (language === 'en' ? '?lang=en' : '');
    const settings = values[values[content.shell].settings];
    const guide = values[settings.navigation].map(index => values[index]).find(item => values[item._key] === 'custom-models-guide');
    assert.equal(values[values[guide.link].href], guidePath);
    assert.equal(values[values[values[guide.title][0]].value], language === 'en' ? 'Model setup' : '模型接入教程');
    const fallback = html.match(/<noscript><main[\s\S]*?<\/main><\/noscript>/)[0];
    assert.ok(fallback.includes(`href="${downloadPath}" aria-describedby="bio-home-platforms">${downloadLabel}</a>`));
    assert.ok(fallback.includes(english ? 'For Windows and macOS' : '支持 Windows 和 macOS'));
    assert.ok(fallback.includes(`href="${pricingPath}"`));
    assert.ok(fallback.includes(`href="${guidePath}"`));
  }
  const alias = await worker.fetch('/?lang=en&ref=paper', { redirect: 'manual' });
  assert.equal(alias.status, 302);
  assert.equal(new URL(alias.headers.get('location'), 'https://bioseeki.com').pathname, '/en');
  assert.match(alias.headers.get('location'), /ref=paper/);

  await t.test('standalone pricing works without scripts and preserves plan allowances in both languages', async () => {
    for (const [path, lang, title] of [['/pricing', 'zh-CN', '定价与订阅'], ['/pricing?lang=en', 'en', 'Plans and pricing']]) {
      const response = await worker.fetch(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-language'), lang);
      const html = await response.text();
      assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`));
      assert.ok(html.includes(`rel="canonical" href="https://bioseeki.com${path}"`));
      assert.ok(html.includes('href="https://api.bioseeki.com/sign-up?redirect=/me"'));
      assert.ok(html.includes(`href="/guides/custom-models${lang === 'en' ? '?lang=en' : ''}"`));
      assert.ok(html.includes(lang === 'en' ? '500 credits when you sign up, plus 5' : '注册赠送 500 积分，每月可生成 5'));
      const cards = [...html.matchAll(/<article\b[^>]*>[\s\S]*?<\/article>/g)].map(match => match[0]);
      assert.equal(cards.length, 3);
      for (const [index, [plan, price, credits, images]] of [
        ['Plus', 69, '2,000', 25], ['Pro', 149, '5,000', 50], ['Heavy', 299, '12,000', 100],
      ].entries()) {
        assert.ok(cards[index].includes(`id="plan-${plan}"`));
        assert.match(cards[index], new RegExp(`<strong[^>]*>${price}</strong>`));
        assert.match(cards[index], new RegExp(`<dd[^>]*>${credits}</dd>`));
        assert.match(cards[index], new RegExp(`<dd[^>]*>${images}(?: 次)?</dd>`));
        assert.ok(cards[index].includes('href="https://api.bioseeki.com/subscriptions"'));
      }
    }
  });

  await t.test('the model setup guide serves localized instructions and screenshots with the original Chinese PDF', async () => {
    const guide = '/guides/custom-models';
    const assets = '/bioseeki/guides/custom-models/';
    for (const [path, language, imageLanguage, title] of [
      [guide, 'zh-CN', 'zh', '接入自己的 API 和模型'],
      [guide + '?lang=en', 'en', 'en', 'Connect your own API and models'],
    ]) {
      const response = await worker.fetch(path);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-language'), language);
      const html = await response.text();
      assert.match(html, new RegExp(`<h1[^>]*>${title}</h1>`));
      assert.ok(html.includes(`rel="canonical" href="https://bioseeki.com${path}"`));
      assert.ok(html.includes(`href="${guide}${language === 'en' ? '' : '?lang=en'}" lang=`));
      assert.ok(html.includes(`href="${assets}bioseeki-custom-models-zh.pdf" download=`));
      for (const screenshot of ['settings', 'catalog', 'models', 'picker']) {
        assert.ok(html.includes(`src="${assets}${screenshot}-${imageLanguage}.webp"`));
      }
      for (const id of ['start', 'catalog', 'custom-api', 'test', 'troubleshooting']) {
        assert.ok(html.includes(`href="#${id}"`) && html.includes(`id="${id}"`));
      }
      assert.ok(html.includes('https://api.deepseek.com') && html.includes('deepseek-flash'));
    }
  });
});
