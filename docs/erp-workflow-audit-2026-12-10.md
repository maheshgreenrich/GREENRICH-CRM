# Greenrich ONE ERP — reference-to-live architecture and workflow audit
Date: 2026-12-10. Reference: user-supplied mini_erp(3).html (792 lines, ~142 KB).
Live repository: maheshgreenrich/GREENRICH-CRM.
This records observed wiring and current gaps. It does not claim full end-to-end production certification.

## User rule
Inventory FG/SFG/IM: single Create MO action, never independent Create WO.
Raw material or purchasable item: Create PO. WO is subordinate to the approved MO and the BOM.
MO creation, superior approval and physical stock movement are different stages.

## 1. Reference demo architecture
The source is self-contained HTML + CSS + JS; it has no server or remote DB.
I = product master/stock and vendor balances; B = multi-level BOM; O = operation/vendor.
S = sales, requisitions, PO, GRN, MO, WO, job work, scrap, QC, dispatch collections.
It persists in browser localStorage key merp4; audit in merp4a; settings/checkpoints in merp4cp.
The name/role picker is user-controlled and is NOT real authentication.
Historical v4-v17 layers redefine multiple JavaScript functions; runtime LAST definitions take precedence.

Relevant reference functions: plan, plan2, ptree (explode demand);
createMO, moAct, wst (draft approval and WO readiness);
genPR, prAct, prAdd, prSel, prPO, poAct, grnNew, grnQC, grnInv;
startWO, recvWO, doneWO, jwMore, jwClose, ncrClose;
quality/dispatch acceptance, track, auditDiff, chat, backup/restore.
Demo sequence: Product/SO → MO Draft → Production Manager approval → BOM WOs
→ raw material readiness → in-house process or vendor issue/receive
→ actual usage, scrap, partial return, QC/NCR → FG → dispatch.
Purchase sequence: shortages → requisition → approval → quotations → selected vendor
→ PO/RFQ → approve/issue → partial GRN → QC → accepted stock → invoice match.

## 2. Live source files, storage and transaction ownership
| User-facing path | Source | Persistence | Important constraints |
|---|---|---|---|
| Navigation/auth | secure.html, greenrich-one.js | Supabase Auth/company settings | Active route click and company/role checks |
| Product / BOM | greenrich-inventory.js | gr_crm_records(kind=products); gr_ops_records(kind=material,bom) | CRM SKU distinct from material code. Explicit alias bridge only. |
| MO | greenrich-manufacturing.js | gr_manufacturing_orders | Identity mo_number, Draft/Confirmed/Cancelled, created_by/at |
| WO | greenrich-manufacturing.js | gr_ops_records(kind=work_order) | Link by payload.mo_id; each has product, operation, vendor, qty, BOM revision, hierarchy level |
| PR | greenrich-manufacturing.js | gr_ops_records(kind=requisition) | Current list/create/detail; NOT yet a complete quote/approval engine |
| PO/GRN | greenrich-production.js | gr_production_documents(kind=po,receipt) | gr_production_action → gr_production_private.command enforces purchase/posting |
| Jobwork & QC | greenrich-production.js | gr_production_documents(kind=job,return,qc) | Existing server issue/accept/quality flows are independent of new MO WOs |
| RM/SFG stock | production workspace | gr_production_balances + gr_production_events | Production posting via gr_production_private.post |
| Warehouse location | inventory | gr_inventory_locations, gr_inventory_location_balances, gr_inventory_location_movements | Verified count/transfer via gr_inventory_location_action |
| FG saleable stock | CRM products | gr_crm_records products payload.stock | Existing Quality acceptance posts good FG |
| Activity | ERP Activity | gr_erp_activity | gr_erp_private.log_activity database trigger, record-specific |
| Product photo | Inventory Product | Supabase Storage: gr-product-images | company/origin/item/user/uuid.ext; JPEG/PNG/WebP max 3MB; URL in product payload |

## 3. Enforced MO lifecycle introduced
- Product button passes company, SKU, source and UOM; Create MO only.
- Draft MO saved in gr_manufacturing_orders; database already generates mo_number.
- A user with stock approve permission reviews; non-Admin creator cannot approve own MO.
- Server gr_mfg_review calls a database update protected by gr_mfg_private.guard_review.
- On approved Draft-to-Confirmed change, gr_mfg_private.after_review generates the
  FG/SFG/IM WO hierarchy via gr_mfg_private.create_workorders, within the SAME transaction.
- The whole BOM must have valid positive quantities, no cycles or missing material,
  correct revision, non-kit manufacturing route, and status Validated with needs_review=false.
- Failure rolls back both MO approval and WO inserts, never posts stock.
- WOs are shown inside their own MO in the actual Work Orders tab; each record drills down
  to company-scoped parent, BOM components, production-ledger availability and blockers.
- Approved/In Production/Completed labels derive from the actual linked WO states;
  existing audited status remains Confirmed while no separate completed column exists.

## 4. Roles / company separation
- Stock create/edit permits Draft MO planning; stock approve is a different permission.
- Operation role has stock create/edit but not approve; Director/Admin have stock approval.
- Admin can approve own MO by exception; any other creator needs a distinct supervisor.
- PO has separate purchase permissions; jobwork/quality actions use secure server RPC.
- UI hiding a button is not a security boundary: DB validation and RLS remain necessary.

## 5. Verified current-data cautions
- In the checked grow-india company the 30 BOM rows are marked Validated yet all have
  needs_review=true. They are NOT engineering-released for production approval.
  No live BOM flags were changed.
- At audit time there were 0 saved MOs and one existing legacy WO. Do not silently
  reparent or rewrite historical orders.
- On Hand exists in separate ledgers: physical location stock, production material
  stock and CRM saleable FG. These must be reconciled explicitly before cross-ledger
  consumption and receipt posting. Approval does not do that.
- A transaction-only dry-run verified an unreviewed BOM blocks approval, and verified
  temporary BOM inputs generate linked WOs. All dry-run changes were rolled back.

## 6. Remaining integration gaps (not yet claimed complete)
A. Server-posted WO Start/Finish with in-house consumption, partial output and scrap,
   dependency checking, stock locking and double-posting protection.
B. Multi-component WO-to-Job Work: transfer to vendor, challan, vendor material balance,
   multiple returns, actual used vs scrap vs leftover, service costs and vendor invoice.
   Existing production job_issue/job_accept only covers its own raw-to-SFG model.
C. Requisition approval and quote comparison, persistent PR-to-PO linking, MO/WO source
   references and requisition-from-shortage automation.
D. Finish PR/PO/GRN drill-down and incoming QC/invoice controls within one navigation chain;
   existing PO → receipt RPC path already exists but is not linked to all requisitions.
E. Saleable FG QC posting linked to MO, serials, dispatch, invoice, POD and follow-up.
F. Net-requirements planning for available stock/vendor stock/open POs/open WOs per stage,
   UOM conversion and BOM revision locking. Current generated WO quantities are gross BOM
   snapshot; they are not yet demo-style reservation-aware net requirements.
G. End-to-end isolated integration tests of actual signed-in roles and each stock move.

## 7. Mandatory acceptance gates for completing the entire workflow
1. No Create WO on Inventory; a product has only applicable MO/PO actions.
2. Save a Draft MO with valid company/product/qty/source, and see it in MO list.
3. Same non-Admin creator cannot approve; authorised superior can.
4. An unreviewed/invalid/cyclic BOM refuses approval atomically.
5. A valid approval produces a correct, single MO-linked WO hierarchy, once.
6. Each WO detail links back to its exact MO and shows dependencies/shortages.
7. Work cannot Start unless MO Approved and required materials/previous WOs ready.
8. Material issue/receipt changes real stock once, with actor and immutable ledger event.
9. Job Work issue/receipt preserves vendor balance and records scrap independently.
10. Purchase requisition → approval/quote → PO → GRN → QC → invoice traces its source.
11. Finished quantity only enters FG stock after required QC acceptance.
12. No cross-company leakage, negative stock, duplicate issue, orphan WO or false completion.
