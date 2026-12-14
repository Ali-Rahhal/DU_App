"use client";

import { useCallback, useEffect, useState } from "react";

import { Button, Form, InputGroup } from "react-bootstrap";

import { toast } from "react-toastify";

import OpenInvoiceList, {
  ReservedMap,
} from "@/components/collectionPage/OpenInvoiceList";

import AutomaticPaymentModals from "@/components/collectionPage/AutomaticPaymentModals";

import ManualPaymentModals from "@/components/collectionPage/ManualPaymentModals";

import PaymentPlanModal from "@/components/collectionPage/PaymentPlanModal";

import {
  getPendingOpenInvoices,
  fifoPreview,
  manualPreview,
  getCurrencies,
  getOpenCollectionBatches,
  createCollectionBatch,
  discardCollectionBatch,
} from "@/utils/apiCalls";

import Layout from "@/components/Layout/Layout";
import { GetServerSideProps } from "next";
import { useRouter } from "next/router";

const PAGE_SIZE = 10;

export const getServerSideProps: GetServerSideProps = async (ctx) => {
  const companyId = ctx.req.cookies["companyIdCustomerPortalApp"] ?? null;
  return { props: { companyId } };
};

export default function CollectionPage({
  companyId,
}: {
  companyId: string | null;
}) {
  const [invoices, setInvoices] = useState<any[]>([]);

  const [total, setTotal] = useState(0);

  const [page, setPage] = useState(1);

  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(false);

  const [selectedInvoices, setSelectedInvoices] = useState<any[]>([]);
  const [reserved, setReserved] = useState<ReservedMap>({});

  /*
    Automatic FIFO
  */

  const [showAutomatic, setShowAutomatic] = useState(false);

  const [showAutomaticPreview, setShowAutomaticPreview] = useState(false);

  /*
    Manual Payment
  */

  const [showManual, setShowManual] = useState(false);

  const [showManualPreview, setShowManualPreview] = useState(false);

  const [previewData, setPreviewData] = useState<any>(null);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const [summaryCurrency, setSummaryCurrency] = useState<
    "1" | "2" | "MOH_USD" | "MOH_LBP"
  >(companyId === "SADCO" ? "1" : "MOH_LBP");

  const [currencyMap, setCurrencyMap] = useState({});

  const [previewRequest, setPreviewRequest] = useState<any>(null);
  const [planBatchId, setPlanBatchId] = useState<string | null>(null);
  const [showPlan, setShowPlan] = useState(false);
  const [openBatches, setOpenBatches] = useState<any[]>([]);

  const [plansExpanded, setPlansExpanded] = useState(false);
  const PLANS_PREVIEW = 2;
  const visiblePlans = plansExpanded
    ? openBatches
    : openBatches.slice(0, PLANS_PREVIEW);
  const hiddenPlans = openBatches.length - visiblePlans.length;

  const router = useRouter();

  useEffect(() => {
    const loadCurrencies = async () => {
      const res = await getCurrencies();

      setCurrencyMap(
        Object.fromEntries(
          res.data.result.map((x) => [
            x.currency_code,
            {
              symbol: x.symbol,
              ratio: Number(x.ratio),
              deadAmount: Number(x.deadAmount),
              description: x.description,
              isMain: x.is_main,
              currency_code: x.currency_code,
            },
          ]),
        ),
      );
    };
    loadCurrencies();
  }, []);

  const convertCurrency = (
    amount: number,
    fromCurrency: string,
    toCurrency: string,
  ) => {
    if (
      fromCurrency === toCurrency ||
      !currencyMap[fromCurrency] ||
      !currencyMap[toCurrency]
    )
      return amount;

    const fromRatio = Number(currencyMap[fromCurrency].ratio);
    const toRatio = Number(currencyMap[toCurrency].ratio);

    const usd = amount / fromRatio;

    return usd * toRatio;
  };

  const summary = selectedInvoices.reduce(
    (acc, invoice) => {
      acc.invoice += convertCurrency(
        Number(invoice.remaining_amount),
        invoice.currency_code,
        summaryCurrency,
      );

      acc.vat += convertCurrency(
        Number(invoice.vat_remaining_amount),
        invoice.vat_currency_code,
        summaryCurrency,
      );

      return acc;
    },
    {
      invoice: 0,
      vat: 0,
    },
  );

  const loadInvoices = useCallback(async () => {
    try {
      setLoading(true);
      const res = await getPendingOpenInvoices(
        PAGE_SIZE,
        (page - 1) * PAGE_SIZE,
        search,
      );
      setInvoices(res.data.result.data);
      setTotal(res.data.result.total);
      setReserved(res.data.result.reserved ?? {});
    } catch (err: any) {
      toast.error(err.response?.data?.message || "Failed loading invoices");
    } finally {
      setLoading(false);
    }
  }, [page, search]);

  useEffect(() => {
    loadInvoices();
  }, [loadInvoices]);

  const toggleInvoice = (invoice: any) => {
    setSelectedInvoices((prev) => {
      const exists = prev.some(
        (x) => x.open_invoice_id === invoice.open_invoice_id,
      );

      if (exists) {
        return prev.filter(
          (x) => x.open_invoice_id !== invoice.open_invoice_id,
        );
      }

      return [...prev, invoice];
    });
  };

  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [page, totalPages]);

  const loadOpenBatches = useCallback(async () => {
    try {
      const res = await getOpenCollectionBatches();
      setOpenBatches(res.data.result);
    } catch {
      setOpenBatches([]);
    }
  }, []);

  useEffect(() => {
    loadOpenBatches();
  }, [loadOpenBatches]);

  // Coming back from the result page: /collection?batch=ID opens the plan
  useEffect(() => {
    if (!router.isReady) return;

    const id = router.query.batch;

    if (typeof id === "string") {
      setPlanBatchId(id);
      setShowPlan(true);
    }
  }, [router.isReady, router.query.batch]);

  const createPlan = async () => {
    if (!previewRequest) return;
    try {
      const res = await createCollectionBatch(previewRequest);
      setPlanBatchId(res.data.result.id);
      setShowPlan(true);
      setSelectedInvoices([]);
      loadOpenBatches();
      loadInvoices();
    } catch (e: any) {
      const existingId = e.response?.data?.result?.batchId;
      if (e.response?.status === 409 && existingId) {
        toast.info(e.response.data.message);
        setShowAutomaticPreview(false);
        setShowManualPreview(false);
        setPlanBatchId(existingId);
        setShowPlan(true);
        loadOpenBatches();
        loadInvoices();
        return;
      }
      toast.error(e.response?.data?.message || "Could not create payment plan");
    }
  };

  const legLabel = (status: string) =>
    status === "paid"
      ? "paid"
      : status === "in_progress"
        ? "processing"
        : "due";

  const discardPlan = async (id: string) => {
    if (!window.confirm("Discard this payment plan? Nothing has been charged."))
      return;
    try {
      await discardCollectionBatch(id);
      toast.success("Payment plan discarded");
      setShowPlan(false);
      loadOpenBatches();
      loadInvoices();
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? "Could not discard the plan");
    }
  };

  const timeAgo = (iso?: string) => {
    if (!iso) return "";
    const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins} min ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} h ago`;
    return new Date(iso).toLocaleDateString();
  };

  return (
    <Layout>
      <div className="container-fluid py-4">
        <div className="collection-header mb-4">
          <div className="collection-title">
            <h2>Pending Open Invoices</h2>
            <span className="collection-count">{total} total</span>
          </div>

          <div className="selected-summary">
            <div className="summary-header">
              <div className="selected-counter">
                <i className="ti-check-box" />
                <span>
                  {selectedInvoices.length} invoice
                  {selectedInvoices.length !== 1 && "s"} selected
                </span>
              </div>

              <Form.Select
                size="sm"
                className="summary-currency"
                value={summaryCurrency}
                onChange={(e) =>
                  setSummaryCurrency(
                    e.target.value as "MOH_USD" | "MOH_LBP" | "1" | "2",
                  )
                }
              >
                {companyId === "SADCO" ? (
                  <>
                    <option value="1">LBP</option>
                    <option value="2">USD</option>
                  </>
                ) : (
                  <>
                    <option value="MOH_LBP">LBP</option>
                    <option value="MOH_USD">USD</option>
                  </>
                )}
              </Form.Select>
            </div>

            <div className="summary-cards">
              <div className="summary-card">
                <small>Invoice Total</small>
                <h5>
                  {summary.invoice.toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  })}{" "}
                  {currencyMap[summaryCurrency]?.symbol}
                </h5>
              </div>

              <div className="summary-card">
                <small>VAT Total</small>
                <h5>
                  {summary.vat.toLocaleString(undefined, {
                    maximumFractionDigits: 2,
                  })}{" "}
                  {currencyMap[summaryCurrency]?.symbol}
                </h5>
              </div>
            </div>
          </div>

          <div className="collection-buttons">
            <Button onClick={() => setShowAutomatic(true)}>
              Automatic FIFO
            </Button>

            <Button
              variant="outline-primary"
              disabled={selectedInvoices.length === 0}
              onClick={() => setShowManual(true)}
            >
              Manual Payment
            </Button>
          </div>
        </div>

        {openBatches.length > 0 && (
          <section
            className="pending-plans mb-4"
            aria-label="Unfinished payments"
          >
            <header className="pending-plans-header">
              <div>
                <h6 className="pending-plans-title">Unfinished payments</h6>
                <span className="pending-plans-sub">
                  {openBatches.length} plan{openBatches.length !== 1 && "s"}{" "}
                  waiting
                </span>
              </div>

              {openBatches.length > PLANS_PREVIEW && (
                <button
                  type="button"
                  className="pending-plans-toggle"
                  onClick={() => setPlansExpanded((v) => !v)}
                >
                  {plansExpanded
                    ? "Show less"
                    : `Show all (${openBatches.length})`}
                </button>
              )}
            </header>

            <div className="pending-plans-list">
              {visiblePlans.map((b) => {
                const paidCount = b.legs.filter(
                  (l: any) => l.status === "paid",
                ).length;
                const progress = (paidCount / b.legs.length) * 100;

                return (
                  <article key={b.id} className="plan-card">
                    <div className="plan-card-top">
                      <div className="plan-card-id">
                        <span className="plan-card-code">
                          #{b.id.slice(0, 8).toUpperCase()}
                        </span>
                        <span className="plan-card-age">
                          {timeAgo(b.createdAt)}
                        </span>
                      </div>

                      <div className="plan-card-counts">
                        <span>
                          {b.invoiceCount} invoice{b.invoiceCount !== 1 && "s"}
                        </span>
                        {b.creditCount > 0 && (
                          <span>
                            {b.creditCount} credit{b.creditCount !== 1 && "s"}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="plan-card-legs">
                      {b.legs.map((l: any) => (
                        <div
                          key={l.code}
                          className={`plan-chip is-${l.status}`}
                        >
                          <span className="plan-chip-symbol">{l.symbol}</span>
                          <strong>
                            {Number(l.amount).toLocaleString(undefined, {
                              maximumFractionDigits: 2,
                            })}
                          </strong>
                          <span className="plan-chip-state">
                            {legLabel(l.status)}
                          </span>
                        </div>
                      ))}
                    </div>

                    <div className="plan-card-progress" aria-hidden="true">
                      <span style={{ width: `${progress}%` }} />
                    </div>

                    <div className="plan-card-bottom">
                      <span className="plan-card-paid">
                        {paidCount} of {b.legs.length} paid
                      </span>

                      <div className="plan-card-actions">
                        <Button
                          size="sm"
                          onClick={() => {
                            setPlanBatchId(b.id);
                            setShowPlan(true);
                          }}
                        >
                          Continue
                        </Button>
                        <Button
                          size="sm"
                          variant="outline-danger"
                          onClick={() => discardPlan(b.id)}
                        >
                          Discard
                        </Button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {!plansExpanded && hiddenPlans > 0 && (
              <button
                type="button"
                className="pending-plans-more"
                onClick={() => setPlansExpanded(true)}
              >
                +{hiddenPlans} more plan{hiddenPlans !== 1 && "s"}
              </button>
            )}
          </section>
        )}

        <div className="invoice-search mb-4">
          <InputGroup>
            <Form.Control
              placeholder="Search invoice number..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);

                setPage(1);
              }}
            />

            <Button
              variant="outline-secondary"
              onClick={() => {
                setSearch("");

                setPage(1);
              }}
            >
              Clear
            </Button>
          </InputGroup>
        </div>

        <OpenInvoiceList
          invoices={invoices}
          selectedInvoices={selectedInvoices}
          onToggleInvoice={toggleInvoice}
          loading={loading}
          currencyMap={currencyMap}
          companyId={companyId}
          reserved={reserved}
          onOpenPlan={(id) => {
            setPlanBatchId(id);
            setShowPlan(true);
          }}
        />

        <div className="custom-pagination">
          <button
            className="page-btn"
            disabled={page <= 1}
            onClick={() => setPage(1)}
          >
            <i className="ti-angle-double-left" />
          </button>

          <button
            className="page-btn"
            disabled={page <= 1}
            onClick={() => setPage(page - 1)}
          >
            <i className="ti-angle-left" />
          </button>

          <div className="page-indicator">
            Page <span>{page}</span> of <span>{totalPages}</span>
          </div>

          <button
            className="page-btn"
            disabled={page >= totalPages}
            onClick={() => setPage(page + 1)}
          >
            <i className="ti-angle-right" />
          </button>

          <button
            className="page-btn"
            disabled={page >= totalPages}
            onClick={() => setPage(totalPages)}
          >
            <i className="ti-angle-double-right" />
          </button>
        </div>

        {/* AUTOMATIC FIFO */}

        <AutomaticPaymentModals
          showAutomatic={showAutomatic}
          setShowAutomatic={setShowAutomatic}
          showAutomaticPreview={showAutomaticPreview}
          setShowAutomaticPreview={setShowAutomaticPreview}
          previewData={previewData}
          onFifoPreview={async (data) => {
            try {
              const res = await fifoPreview(data);
              setPreviewRequest({ mode: "fifo", ...data });
              setPreviewData(res.data.result);
              setShowAutomatic(false);
              setShowAutomaticPreview(true);
            } catch (e: any) {
              toast.error(e.response?.data?.message || "FIFO preview failed");
            }
          }}
          onCheckout={createPlan}
          companyId={companyId}
        />

        {/* MANUAL PAYMENT */}

        <ManualPaymentModals
          showManual={showManual}
          setShowManual={setShowManual}
          showManualPreview={showManualPreview}
          setShowManualPreview={setShowManualPreview}
          selectedInvoices={selectedInvoices}
          previewData={previewData}
          onManualPreview={async (data) => {
            try {
              const res = await manualPreview(data);
              setPreviewRequest({ mode: "manual", ...data });
              setPreviewData(res.data.result);
              setShowManual(false);
              setShowManualPreview(true);
            } catch (e: any) {
              toast.error(e.response?.data?.message || "Manual preview failed");
            }
          }}
          onCheckout={createPlan}
          currencyMap={currencyMap}
          companyId={companyId}
        />

        {/* PAYMENT PLAN */}

        <PaymentPlanModal
          show={showPlan}
          batchId={planBatchId}
          onHide={() => {
            setShowPlan(false);
            loadOpenBatches();
          }}
          onDiscard={discardPlan}
        />
      </div>
    </Layout>
  );
}
