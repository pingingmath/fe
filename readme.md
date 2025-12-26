docker run -it -p 5000:5000 libretranslate/libretranslate:latest --load-only en,ur
const targetClass = 'TextTranslator_scalableTranslatorInRtlLayout\_\_O_g0C';

// --- build the KEEP set ---
const keep = new Set();
const targets = document.querySelectorAll('.' + targetClass);

targets.forEach(target => {
// target + descendants
keep.add(target);
target.querySelectorAll('\*').forEach(el => keep.add(el));

// ancestors to <html>
let a = target.parentElement;
while (a) {
keep.add(a);
a = a.parentElement;
}
});

// --- hide everything NOT in keep ---
document.querySelectorAll('\*').forEach(el => {
if (el === document.documentElement || el === document.body) return;

if (!keep.has(el)) {
el.style.visibility = 'hidden';
el.style.pointerEvents = 'none';
}
});

// --- FORCE display:none for specific UI bits ---
document.querySelectorAll(`  [data-layout-id="translatorSidePanel"],
  [data-testid="product-navigation-sidebar"],
  [data-layout-id="sourceTextAreaToolbar"],
  [data-layout-id="targetTextAreaToolbar"]`).forEach(el => {
el.style.display = 'none';
});
