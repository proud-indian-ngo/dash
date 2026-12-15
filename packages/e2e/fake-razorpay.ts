/**
 * A stand-in for the Razorpay API calls the Gift a Smile checkout makes
 * (orders, an order's payments, payment fetch, capture, refund), served by the fake GoWA server
 * under `/razorpay/v1` so E2E needs no further port. The app reaches it
 * through `RAZORPAY_E2E_API_URL`. It follows the rules pi-dash depends on:
 * a capture must equal the authorised amount, nothing is refunded before
 * capture, and a refund repeated with the same idempotency key is the same
 * refund.
 *
 * A spec plays the donor: `POST /razorpay/__pay { orderId, status }` makes
 * the payment Checkout would, `GET /razorpay/__refunds?payment=<id>` lists
 * its refunds, `GET /razorpay/__orders/<id>` shows what the order carried,
 * `POST /razorpay/__fail-refunds { suffix }` refuses refunds whose
 * idempotency key ends so (null stops it) and `POST /razorpay/__reset`
 * forgets everything.
 */
interface Order {
  amount: number;
  currency: string;
  id: string;
  notes: Record<string, string>;
  payment?: unknown;
  receipt: string;
  status: string;
}
interface Payment {
  amount: number;
  amount_refunded: number;
  captured: boolean;
  contact: null;
  created_at: number;
  currency: string;
  email: null;
  fee: number;
  id: string;
  notes: Record<string, string>;
  order_id: string;
  status: string;
  tax: number;
}
interface Refund {
  amount: number;
  created_at: number;
  currency: string;
  id: string;
  payment_id: string;
  status: string;
}

const orders = new Map<string, Order>();
const payments = new Map<string, Payment>();
const refunds = new Map<string, Refund>();
const refundsByKey = new Map<string, Refund>();
/** Refunds whose idempotency key ends with this are refused, as an outage would. */
let failingRefundSuffix: string | null = null;

const run = Date.now().toString(36);
let counter = 0;
const nextId = (prefix: string) => {
  counter += 1;
  return `${prefix}_e2e${run}${counter}`;
};
const seconds = () => Math.floor(Date.now() / 1000);
const refuse = (description: string, status = 400) =>
  Response.json(
    { error: { code: "BAD_REQUEST_ERROR", description } },
    { status }
  );

type Handler = (
  request: Request & { params: Record<string, string> }
) => Promise<Response> | Response;

export const razorpayRoutes: Record<string, Record<string, Handler>> = {
  "/razorpay/__fail-refunds": {
    POST: async (request) => {
      const { suffix } = (await request.json()) as { suffix: string | null };
      failingRefundSuffix = suffix;
      return Response.json({});
    },
  },
  "/razorpay/__orders/:id": {
    GET: (request) => {
      const order = orders.get(request.params.id ?? "");
      return order ? Response.json(order) : refuse("no such order", 404);
    },
  },
  "/razorpay/__pay": {
    POST: async (request) => {
      const {
        amount,
        orderId,
        status = "captured",
      } = (await request.json()) as {
        /** A different amount than the order's, for the mismatch case. */
        amount?: number;
        orderId: string;
        status?: "authorized" | "captured";
      };
      const order = orders.get(orderId);
      if (!order) {
        return refuse("no such order", 404);
      }
      const payment: Payment = {
        amount: amount ?? order.amount,
        amount_refunded: 0,
        captured: status === "captured",
        contact: null,
        created_at: seconds(),
        currency: order.currency,
        email: null,
        fee: 0,
        id: nextId("pay"),
        notes: order.notes,
        order_id: order.id,
        status,
        tax: 0,
      };
      payments.set(payment.id, payment);
      if (payment.captured) {
        order.status = "paid";
      }
      return Response.json(payment);
    },
  },
  "/razorpay/__reset": {
    // A spec that lists payments starts from none: other specs' payments
    // belong to Baskets that no longer exist.
    POST: () => {
      orders.clear();
      payments.clear();
      refunds.clear();
      refundsByKey.clear();
      failingRefundSuffix = null;
      return Response.json({});
    },
  },
  "/razorpay/__refunds": {
    GET: (request) => {
      const payment = new URL(request.url).searchParams.get("payment");
      return Response.json(
        [...refunds.values()].filter((refund) => refund.payment_id === payment)
      );
    },
  },
  "/razorpay/v1/orders": {
    POST: async (request) => {
      const body = (await request.json()) as {
        amount: number;
        currency: string;
        notes?: Record<string, string>;
        payment?: unknown;
        receipt: string;
      };
      if (body.receipt.length > 40) {
        return refuse("receipt: the length must be no more than 40.");
      }
      const order: Order = {
        amount: body.amount,
        currency: body.currency,
        id: nextId("order"),
        notes: body.notes ?? {},
        payment: body.payment,
        receipt: body.receipt,
        status: "created",
      };
      orders.set(order.id, order);
      return Response.json(order);
    },
  },
  "/razorpay/v1/orders/:id/payments": {
    GET: (request) => {
      const items = [...payments.values()].filter(
        (payment) => payment.order_id === request.params.id
      );
      return Response.json({
        count: items.length,
        entity: "collection",
        items,
      });
    },
  },
  "/razorpay/v1/payments": {
    GET: (request) => {
      const query = new URL(request.url).searchParams;
      const from = Number(query.get("from") ?? 0);
      const to = Number(query.get("to") ?? Number.MAX_SAFE_INTEGER);
      const skip = Number(query.get("skip") ?? 0);
      const count = Number(query.get("count") ?? 10);
      const items = [...payments.values()]
        .filter(
          (payment) => payment.created_at >= from && payment.created_at <= to
        )
        .slice(skip, skip + count);
      return Response.json({
        count: items.length,
        entity: "collection",
        items,
      });
    },
  },
  "/razorpay/v1/payments/:id": {
    GET: (request) => {
      const payment = payments.get(request.params.id ?? "");
      return payment
        ? Response.json(payment)
        : refuse("The id provided does not exist", 404);
    },
  },
  "/razorpay/v1/payments/:id/capture": {
    POST: async (request) => {
      const payment = payments.get(request.params.id ?? "");
      const { amount } = (await request.json()) as { amount: number };
      if (!payment) {
        return refuse("The id provided does not exist", 404);
      }
      if (payment.status !== "authorized") {
        return refuse("This payment has already been captured");
      }
      if (amount !== payment.amount) {
        return refuse("Capture amount must be equal to the amount authorized");
      }
      payment.status = "captured";
      payment.captured = true;
      return Response.json(payment);
    },
  },
  "/razorpay/v1/payments/:id/refund": {
    POST: async (request) => {
      const payment = payments.get(request.params.id ?? "");
      const { amount } = (await request.json()) as { amount: number };
      if (!payment) {
        return refuse("The id provided does not exist", 404);
      }
      const key = request.headers.get("x-refund-idempotency") ?? "";
      if (failingRefundSuffix !== null && key.endsWith(failingRefundSuffix)) {
        return refuse("The server encountered an error", 500);
      }
      const repeated = refundsByKey.get(key);
      if (repeated) {
        return Response.json(repeated);
      }
      if (!payment.captured) {
        return refuse(
          "The payment status should be captured for action to be taken"
        );
      }
      if (amount <= 0 || payment.amount_refunded + amount > payment.amount) {
        return refuse(
          "The total refund amount is greater than the refund payment amount"
        );
      }
      const refund: Refund = {
        amount,
        created_at: seconds(),
        currency: payment.currency,
        id: nextId("rfnd"),
        payment_id: payment.id,
        status: "processed",
      };
      payment.amount_refunded += amount;
      refunds.set(refund.id, refund);
      if (key) {
        refundsByKey.set(key, refund);
      }
      return Response.json(refund);
    },
  },
};
