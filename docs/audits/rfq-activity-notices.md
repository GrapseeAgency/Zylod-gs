# RFQ activity is a refresh signal, not a purchase receipt

For shared RFQ activity, `rfq:new-quote`, `rfq:quote-accepted`, `rfq:quote-rejected` and `rfq:converted` carry only `{rfqId}`. The event name describes what changed. Refresh the normal participant detail endpoint for the applicable sheet or order. The existing closure signal remains `rfq:status` with request ID and closed status. Shared notices contain no quote identifiers, revisions, unit prices, totals, delivery estimates, supplier messages or order references.

The affected supplier still receives its own quote decision reference via its supplier feed; the fulfilling supplier still receives the real order notification. The buyer's comparison, winning order details, persisted historical submissions, stock ledger and conversion receipt are unchanged. No new business writes or notification subscriptions were introduced.

The launch guard `rfq-activity-notice` creates ordinary synthetic offers, rejection, award and conversion, and captures outgoing producer events using a temporary loopback sink. It also checks the participant-specific detail views and the exact resulting unpaid fixture order/stock movement.
