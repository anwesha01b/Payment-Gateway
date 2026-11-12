import type { Product, ShopOrder } from './store.ts';

const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const money = (paise: number) => rupees.format(paise / 100);

/** Everything put into a page goes through this, so data can never become markup. */
export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  );
}

function page(title: string, body: string, head = ''): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} · Asha Textiles</title>
<style>
  :root { color-scheme: light dark; --line: #d4d4d8; --muted: #71717a; --accent: #4f46e5; --good: #047857; }
  @media (prefers-color-scheme: dark) { :root { --line: #3f3f46; --muted: #a1a1aa; --accent: #818cf8; --good: #34d399; } }
  body { font-family: system-ui, sans-serif; line-height: 1.5; max-width: 46rem; margin: 0 auto; padding: 1.5rem 1rem 4rem; }
  header { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid var(--line); padding-bottom: .75rem; margin-bottom: 1.5rem; }
  header a { color: inherit; text-decoration: none; font-weight: 600; font-size: 1.15rem; }
  nav a { font-weight: 400; font-size: .9rem; color: var(--accent); margin-left: 1rem; }
  .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); }
  .card { border: 1px solid var(--line); border-radius: .75rem; padding: 1rem; }
  .card h2 { margin: 0 0 .25rem; font-size: 1.05rem; }
  .muted { color: var(--muted); font-size: .9rem; }
  .price { font-size: 1.25rem; font-weight: 600; margin: .75rem 0; }
  button, .button { font: inherit; cursor: pointer; border-radius: .5rem; padding: .5rem .9rem; border: 1px solid var(--accent); background: var(--accent); color: white; width: 100%; margin-top: .4rem; }
  button.secondary { background: transparent; color: var(--accent); }
  .status { font-size: 1.4rem; font-weight: 600; }
  .paid { color: var(--good); }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { text-align: left; padding: .5rem .5rem .5rem 0; border-bottom: 1px solid var(--line); }
  code { font-size: .85em; }
  .note { border-left: 3px solid var(--line); padding-left: .75rem; margin-top: 2rem; }
</style>
${head}
</head>
<body>
<header>
  <a href="/">Asha Textiles</a>
  <nav><span class="muted">demo shop</span><a href="/orders">Orders</a></nav>
</header>
${body}
</body>
</html>`;
}

export function catalogue(products: Product[]): string {
  const cards = products
    .map(
      (product) => `
  <form class="card" method="post" action="/buy">
    <h2>${escapeHtml(product.name)}</h2>
    <p class="muted">${escapeHtml(product.description)}</p>
    <p class="price">${money(product.price)}</p>
    <input type="hidden" name="product" value="${escapeHtml(product.id)}">
    <button name="flow" value="redirect">Buy</button>
    <button name="flow" value="embed" class="secondary">Buy without leaving this page</button>
  </form>`,
    )
    .join('');
  return page(
    'Shop',
    `<div class="grid">${cards}</div>
<p class="note muted">This shop runs on a PayGate <strong>test key</strong>, so no real money moves.
On the payment page, use “Simulate success” to finish a purchase.</p>`,
  );
}

/** The page for "buy without leaving": it opens PayGate's checkout over itself. */
export function embeddedCheckout(order: ShopOrder, checkoutUrl: string): string {
  const orderId = JSON.stringify(order.id);
  return page(
    'Pay',
    `<h1>${escapeHtml(order.product.name)}</h1>
<p class="price">${money(order.product.price)}</p>
<button id="pay">Pay now</button>
<p class="muted" id="hint">The payment window opens on top of this page.</p>
<script src="${escapeHtml(checkoutUrl)}/checkout.js"></script>
<script>
  function pay() {
    PayGate.open({
      orderId: ${orderId},
      // The browser says the payment went through. That is enough to move the
      // customer along, but the next page asks the server, which asks PayGate.
      onSuccess: function () { location.href = '/thanks?order_id=' + encodeURIComponent(${orderId}); },
      onClose: function () { document.getElementById('hint').textContent = 'Payment window closed. You can open it again.'; },
    });
  }
  document.getElementById('pay').addEventListener('click', pay);
  pay();
</script>`,
  );
}

export function orderStatus(order: ShopOrder): string {
  const details = `<table>
  <tr><th>Item</th><td>${escapeHtml(order.product.name)}</td></tr>
  <tr><th>Amount</th><td>${money(order.product.price)}</td></tr>
  <tr><th>Order</th><td><code>${escapeHtml(order.id)}</code></td></tr>
</table>`;

  if (order.paid) {
    return page(
      'Thank you',
      `<p class="status paid">Thank you! Your order is paid.</p>
${details}
<p class="note muted">The shop learned this from ${escapeHtml(order.paidVia ?? 'PayGate')}, not from
anything in this page’s address. Only then would it ship the order.</p>
<p><a href="/">Back to the shop</a></p>`,
    );
  }
  return page(
    'Waiting for payment',
    `<p class="status">We have not received your payment yet.</p>
${details}
<p class="muted">This page checks again every few seconds. If you have paid and reported it, we are
waiting for the payment to be confirmed.</p>
<p><a href="/">Back to the shop</a></p>`,
    // Simple and dependency-free: reload until the order is paid.
    '<meta http-equiv="refresh" content="4">',
  );
}

export function orderList(orders: ShopOrder[]): string {
  const rows = orders
    .map(
      (order) => `<tr>
  <td>${order.placedAt.toLocaleTimeString('en-IN')}</td>
  <td>${escapeHtml(order.product.name)}</td>
  <td>${money(order.product.price)}</td>
  <td>${order.paid ? `<span class="paid">Paid</span> <span class="muted">(via ${escapeHtml(order.paidVia ?? '')})</span>` : 'Awaiting payment'}</td>
  <td><a href="/thanks?order_id=${encodeURIComponent(order.id)}"><code>${escapeHtml(order.id)}</code></a></td>
</tr>`,
    )
    .join('');
  return page(
    'Orders',
    `<h1>Orders</h1>
${
  orders.length === 0
    ? '<p class="muted">No orders yet.</p>'
    : `<table><tr><th>Placed</th><th>Item</th><th>Amount</th><th>Status</th><th>Order</th></tr>${rows}</table>`
}
<p class="note muted">What the shop’s own records say. They are kept in memory and reset when the shop restarts.</p>`,
  );
}

export function message(title: string, text: string): string {
  return page(
    title,
    `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(text)}</p><p><a href="/">Back to the shop</a></p>`,
  );
}
