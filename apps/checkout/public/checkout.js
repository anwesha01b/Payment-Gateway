/*
 * PayGate checkout.js: opens the hosted checkout on top of a merchant's page.
 *
 *   <script src="https://<checkout host>/checkout.js"></script>
 *   <script>
 *     PayGate.open({
 *       orderId: 'order_...',                 // created by your server
 *       onSuccess: function (result) { ... }, // { orderId, paymentId }
 *       onClose: function () { ... },
 *     });
 *   </script>
 *
 * IMPORTANT: onSuccess runs in the customer's browser, where anything can be
 * faked. Use it to update the page, never to release goods. Confirm the payment
 * on your server, from the webhook or by fetching the order with your API key.
 */
(function () {
  'use strict';

  var ORDER_ID = /^order_[0-9A-Za-z]{16}$/;
  // The checkout lives wherever this script was loaded from.
  var checkoutOrigin = new URL(document.currentScript.src).origin;
  var active = null;

  function open(options) {
    if (!options || !ORDER_ID.test(options.orderId)) {
      throw new Error('PayGate.open: orderId must be an order id such as order_9A33XWu170gUtm8k');
    }
    if (active) {
      active.close();
    }

    var overlay = document.createElement('div');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Payment');
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;background:rgba(15,23,42,.6);' +
      'display:flex;align-items:center;justify-content:center;';

    var frame = document.createElement('iframe');
    frame.src = checkoutOrigin + '/pay/' + options.orderId + '?embed=1';
    frame.title = 'PayGate checkout';
    // Lets the "Copy" buttons inside the checkout work.
    frame.allow = 'clipboard-write';
    frame.style.cssText =
      'width:100%;max-width:460px;height:100%;max-height:760px;border:0;background:transparent;' +
      'color-scheme:normal;';
    overlay.appendChild(frame);

    var previousOverflow = document.body.style.overflow;
    var succeeded = false;

    function onMessage(event) {
      // Only messages from the checkout frame this call created are trusted.
      if (event.origin !== checkoutOrigin || event.source !== frame.contentWindow) {
        return;
      }
      var data = event.data;
      if (!data || data.source !== 'paygate') {
        return;
      }
      if (data.type === 'close') {
        close();
      } else if (data.type === 'status' && data.status === 'paid' && !succeeded) {
        succeeded = true;
        if (typeof options.onSuccess === 'function') {
          options.onSuccess({ orderId: data.order_id, paymentId: data.payment_id });
        }
      }
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        close();
      }
    }

    function close() {
      if (active !== handle) {
        return;
      }
      active = null;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      overlay.remove();
      if (typeof options.onClose === 'function') {
        options.onClose();
      }
    }

    var handle = { close: close };
    active = handle;
    window.addEventListener('message', onMessage);
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    document.body.appendChild(overlay);
    return handle;
  }

  window.PayGate = { open: open };
})();
