/**
 * The receipt the Penpot "ItreAI Expense" boards show, used by mock scans
 * (`npm run demo`, `npm run testmode`) so the flow reads like the design.
 * Items $52.00, tax and service $10.40, discount $2.60: $59.80.
 */
export const DEMO_RECEIPT = {
  merchant: "Dinner",
  menu: [
    { nm: "Burger Deluxe", cnt: 1, price: 14.0 },
    { nm: "Caesar Salad", cnt: 1, price: 10.0 },
    { nm: "Soft Drink", cnt: 2, price: 6.0 },
    { nm: "Chicken Wings", cnt: 7, price: 14.0 },
    { nm: "Cheesecake", cnt: 1, price: 8.0 },
  ],
  subtotal_price: 52.0,
  tax_price: 5.2,
  service_price: 5.2,
  discount_price: 2.6,
  total_price: 59.8,
};
