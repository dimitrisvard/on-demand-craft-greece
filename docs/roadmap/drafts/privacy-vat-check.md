# Draft: privacy text for the VAT check and the purchase order

Draft for the owner and a lawyer. Nothing here is on the website. The privacy policy needs the text before the flags
`portal.vat_check` and `portal.po_terms` are switched on.

## What the code does

| Data | Where | Kept |
|---|---|---|
| VAT number of the customer (without spaces) | sent to the VIES service of the European Commission, without name, address or order | not known; terms of the Commission |
| Our own VAT number, only when the owner entered it | sent with the question, for a consultation number | as above |
| Answer of the register: valid or not, time, consultation number, name and address when the member state gives them | table `vat_checks` | 30 days |
| Result of an order: number as written, result, time, consultation number, who has looked at it | table `order_vat_checks` | as long as the order |
| Number and file of the customer's purchase order, agreed payment days | tables `order_po_terms` and `po_files`, private file storage | as long as the order; a file that no order uses 7 days. Hidden data of a photo is removed first |
| Whether a customer may pay against a purchase order, who decided and when | table `customer_po_terms` | as long as the customer |

The customer sees name and address of the register nowhere; staff compare them with the invoice address. No decision is
taken by itself: a wrong number stops no order and changes no price.

## Text for the privacy policy (English master, for review)

> **Check of VAT numbers.** When you accept a quote, we check your VAT number in the VIES register of the European Commission. We send
> only the number (and our own, when a proof of the check is needed). We keep the result, its date and the consultation
> number with your order. Name and address from the register are deleted after 30 days.
>
> **Purchase orders.** If you pay by invoice against your purchase order, we keep its number and the file you upload with your order.
> Only our staff and you can open the file. A file you do not use is deleted after 7 days.

Open for the lawyer: legal basis (proof for tax law, or the contract), how long the result must be kept for the tax
office, VAT numbers of sole traders (they are personal data in some member states).
