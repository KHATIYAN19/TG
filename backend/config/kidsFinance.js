/*
  KIDS STORE: the books. What an admin can record by hand, besides each order's own spend.
  income, expense, asset can be left unpaid. The other four are money that has already moved.
*/
export const FINANCE_TYPES = Object.freeze({
  expense: {
    label: "Business cost", canBeUnpaid: true,
    categories: {
      printing: "Printing", stock_purchase: "Stock purchase", packaging: "Packaging material", courier: "Courier and delivery",
      advertising: "Advertising", salaries: "Salaries and freelancers", rent: "Rent and utilities", software: "Software and hosting",
      payment_charges: "Payment and bank charges", professional_fees: "Professional fees", taxes: "Taxes and government fees",
      office: "Office supplies", travel: "Travel", loan_interest: "Loan interest", other_expense: "Other cost",
    },
  },
  income: {
    label: "Other income", canBeUnpaid: true,
    categories: {
      offline_sales: "Offline sales", bulk_sales: "School and bulk sales", events: "Events and workshops", licensing: "Licensing and royalties",
      affiliate: "Affiliate earnings", interest: "Interest earned", other_income: "Other income",
    },
  },
  asset: {
    label: "Equipment or asset bought", canBeUnpaid: true,
    categories: { equipment: "Machines and equipment", computers: "Computers and phones", furniture: "Furniture", deposit: "Security deposit", other_asset: "Other asset" },
  },
  owner_in: { label: "Money put in by owner", categories: { opening_balance: "Opening balance", investment: "Investment" } },
  owner_out: { label: "Money taken out by owner", categories: { withdrawal: "Withdrawal" } },
  loan_in: { label: "Loan received", categories: { loan: "Loan" } },
  loan_repaid: { label: "Loan repaid", categories: { repayment: "Loan repayment (without interest)" } },
});

export const FINANCE_METHODS = Object.freeze({
  "": "Not said", upi: "UPI", bank: "Bank transfer", card: "Card", cash: "Cash", cheque: "Cheque", other: "Other",
});

/* What one order cost the business. */
export const SPEND_PARTS = Object.freeze({
  goodsPaise: "Printing or product cost",
  packagingPaise: "Packaging",
  courierPaise: "Courier",
  gatewayFeePaise: "Payment gateway fee",
  otherPaise: "Anything else",
});
