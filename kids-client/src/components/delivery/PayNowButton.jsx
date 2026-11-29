import { useState } from "react";
import { LockSimple } from "@phosphor-icons/react";

import { checkoutApi } from "../../api/checkout.js";
import { ordersApi } from "../../api/orders.js";
import { preferredGateway } from "../../config/payment.js";
import { useSubmit } from "../../hooks/useSubmit.js";
import { saveOrderKey } from "../../lib/orderKeys.js";
import { openPayment } from "../../payment/openPayment.js";
import Alert from "../ui/Alert.jsx";
import Button from "../ui/Button.jsx";

/*
  Finishes paying for a saved printed order. The server may answer with a new order number
  (an old order is restarted), so onPaid is told which one was paid.
*/
export default function PayNowButton({ orderId, orderKey, onPaid, children = "Complete payment" }) {
  const [notice, setNotice] = useState("");
  const { busy, failure, run } = useSubmit();

  const pay = () =>
    run(async () => {
      setNotice("");
      const body = preferredGateway ? { gateway: preferredGateway } : {};
      const started = await (orderKey ? checkoutApi.pay(orderId, orderKey, body) : ordersApi.pay(orderId, body));
      const key = started.orderKey || (started.orderId === orderId ? orderKey : "");
      if (key) saveOrderKey(started.orderId, key);
      if (started.state === "paid" || !started.checkout) { onPaid(started.orderId); return; }

      const outcome = await openPayment({
        checkout: started.checkout,
        description: started.title,
        prefill: started.contact,
        verify: (proof) => (key ? checkoutApi.verify(started.orderId, key, proof) : ordersApi.verify(started.orderId, proof)),
      });
      if (outcome.status === "paid") onPaid(started.orderId);
      else if (outcome.status === "failed") setNotice(outcome.message);
      else if (outcome.status === "dismissed") setNotice("Payment not completed. If money left your account, don't pay again: check back in a few minutes.");
    });

  return (
    <div className="space-y-2">
      {notice && <Alert>{notice}</Alert>}
      {failure && <Alert retryAfter={failure.retryAfter}>{failure.message}</Alert>}
      <Button type="button" variant="buy" size="lg" block busy={busy} onClick={pay}>
        <LockSimple size={20} weight="fill" aria-hidden="true" /> {children}
      </Button>
    </div>
  );
}
