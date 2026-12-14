import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { Button, Spinner, Table } from "react-bootstrap";
import { toast } from "react-toastify";
import Layout from "@/components/Layout/Layout";
import { getCollectionIntent, payCollectionBatchLeg } from "@/utils/apiCalls";

const fmt = (n: any) =>
  Number(n ?? 0).toLocaleString(undefined, { maximumFractionDigits: 2 });

export default function CollectionResultPage() {
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : null;

  const [data, setData] = useState<any>(null);
  const [paying, setPaying] = useState(false);

  // Poll until the payment is settled
  useEffect(() => {
    if (!id) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      try {
        const res = await getCollectionIntent(id);
        if (cancelled) return;

        const r = res.data.result;
        setData(r);

        if (r.status === "pending" || r.status === "processing") {
          timer = setTimeout(load, 3000);
        }
      } catch {
        if (!cancelled) timer = setTimeout(load, 5000);
      }
    };

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id]);

  const paidLeg = data?.batch?.legs?.find(
    (l: any) => l.code === data?.leg_code,
  );
  const nextLeg = data?.batch?.legs?.find((l: any) => l.status === "due");

  const payNext = async () => {
    if (!data?.batch || !nextLeg) return;

    setPaying(true);
    try {
      const r = await payCollectionBatchLeg(data.batch.id, nextLeg.code);
      window.location.href = r.data.result.collectUrl;
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? "Could not start payment");
      setPaying(false);
    }
  };

  const backToInvoices = () =>
    router.push(
      data?.batch && nextLeg
        ? `/collection?batch=${data.batch.id}`
        : "/collection",
    );

  return (
    <Layout>
      <section className="result-page">
        <div className="result-wrapper">
          {!data && (
            <div className="result-loading">
              <Spinner animation="border" />
            </div>
          )}

          {data?.status === "paid" && (
            <div className="result-card is-success">
              <div className="result-icon">
                <svg viewBox="0 0 52 52" aria-hidden="true">
                  <circle className="result-icon-ring" cx="26" cy="26" r="24" />
                  <path className="result-icon-check" d="M15 27 l8 8 l14 -16" />
                </svg>
              </div>

              <h2>Payment received</h2>

              <p className="result-amount">
                {paidLeg?.symbol} {fmt(data.amount)}
              </p>

              <p className="result-meta">
                {data.paid_at
                  ? new Date(data.paid_at).toLocaleString()
                  : "Just now"}
              </p>

              {data.batch && (
                <div className="result-legs">
                  <h6>This payment</h6>

                  {data.batch.legs.map((leg: any) => (
                    <div key={leg.code} className={`plan-leg is-${leg.status}`}>
                      <div className="plan-leg-info">
                        <span className="plan-leg-currency">{leg.symbol}</span>
                        <strong className="plan-leg-amount">
                          {fmt(leg.amount)}
                        </strong>
                      </div>
                      <span className={`plan-status plan-status-${leg.status}`}>
                        {leg.status === "paid"
                          ? "Paid"
                          : leg.status === "due"
                            ? "Still due"
                            : "Processing"}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {data.allocations?.length > 0 && (
                <div className="result-allocations">
                  <h6>Applied to invoices</h6>
                  <Table size="sm" responsive className="mb-0">
                    <thead>
                      <tr>
                        <th>Invoice</th>
                        <th>Allocated</th>
                        <th>Remaining</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.allocations.map((a: any, i: number) => (
                        <tr key={i}>
                          <td>#{a.transaction_header_code}</td>
                          <td>
                            {fmt(a.allocated_usd)}$
                            {a.vat_applied_usd > 0 && (
                              <small className="d-block text-muted">
                                incl. VAT {fmt(a.vat_applied_usd)}$
                              </small>
                            )}
                          </td>
                          <td>{fmt(a.remaining_after_payment_usd)}$</td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}

              {nextLeg ? (
                <div className="result-next">
                  <p>
                    Still to pay: {nextLeg.symbol} {fmt(nextLeg.amount)}
                  </p>
                  <Button
                    className="result-btn-primary"
                    disabled={paying}
                    onClick={payNext}
                  >
                    {paying ? (
                      <Spinner size="sm" />
                    ) : (
                      `Pay ${nextLeg.symbol} now`
                    )}
                  </Button>
                  <Button
                    variant="outline-secondary"
                    className="result-btn-ghost"
                    onClick={backToInvoices}
                  >
                    Back to invoices
                  </Button>
                </div>
              ) : (
                <div className="result-next">
                  <Button
                    className="result-btn-primary"
                    onClick={() => router.push("/collection")}
                  >
                    Back to invoices
                  </Button>
                </div>
              )}
            </div>
          )}

          {data?.status === "failed" && (
            <div className="result-card is-failed">
              <div className="result-icon is-failed">
                <svg viewBox="0 0 52 52" aria-hidden="true">
                  <circle className="result-icon-ring" cx="26" cy="26" r="24" />
                  <path
                    className="result-icon-check"
                    d="M18 18 l16 16 M34 18 l-16 16"
                  />
                </svg>
              </div>
              <h2>Payment not completed</h2>
              <p className="result-meta">
                Nothing was charged. You can try this currency again.
              </p>
              <Button className="result-btn-primary" onClick={backToInvoices}>
                Back to payment plan
              </Button>
            </div>
          )}

          {data &&
            (data.status === "pending" || data.status === "processing") && (
              <div className="result-card is-pending">
                <Spinner animation="border" className="result-spinner" />
                <h2>Confirming your payment</h2>
                <p className="result-meta">
                  This usually takes a few seconds. Please keep this page open.
                </p>
              </div>
            )}
        </div>
      </section>
    </Layout>
  );
}
