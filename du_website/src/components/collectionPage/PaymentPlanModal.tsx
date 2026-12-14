import { useEffect, useState } from "react";
import { Modal, Button, Spinner } from "react-bootstrap";
import { toast } from "react-toastify";
import { getCollectionBatch, payCollectionBatchLeg } from "@/utils/apiCalls";

const STATUS_LABEL: Record<string, string> = {
  paid: "Paid",
  due: "Due",
  in_progress: "Processing",
};

interface Props {
  show: boolean;
  batchId: string | null;
  onHide: () => void;
  onDiscard: (id: string) => void;
}

export default function PaymentPlanModal({
  show,
  batchId,
  onHide,
  onDiscard,
}: Props) {
  const [batch, setBatch] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);

  useEffect(() => {
    if (!show || !batchId) return;

    setLoading(true);
    getCollectionBatch(batchId)
      .then((r) => setBatch(r.data.result))
      .catch((e) =>
        toast.error(e.response?.data?.message ?? "Could not load payment plan"),
      )
      .finally(() => setLoading(false));
  }, [show, batchId]);

  const payLeg = async (code: string) => {
    if (!batchId) return;

    setBusyCode(code);
    try {
      const r = await payCollectionBatchLeg(batchId, code);
      window.location.href = r.data.result.collectUrl;
    } catch (e: any) {
      toast.error(e.response?.data?.message ?? "Could not start payment");
      setBusyCode(null);
    }
  };

  const allPaid = batch?.legs?.every((l: any) => l.status === "paid");

  const canDiscard =
    batch &&
    !batch.legs.some(
      (l: any) => l.status === "paid" || l.status === "in_progress",
    );

  return (
    <Modal
      show={show}
      onHide={busyCode ? undefined : onHide}
      centered
      className="plan-modal"
    >
      <Modal.Header closeButton={!busyCode}>
        <Modal.Title>Payment plan</Modal.Title>
      </Modal.Header>

      <Modal.Body>
        {loading && !batch && (
          <div className="text-center py-4">
            <Spinner animation="border" size="sm" />
          </div>
        )}

        {batch && (
          <>
            <p className="plan-intro">
              Each currency is paid separately. You can leave and come back, and
              this plan is kept.
            </p>

            <div className="plan-legs">
              {batch.legs.map((leg: any) => (
                <div key={leg.code} className={`plan-leg is-${leg.status}`}>
                  <div className="plan-leg-info">
                    <span className="plan-leg-currency">{leg.symbol}</span>
                    <strong className="plan-leg-amount">
                      {Number(leg.amount).toLocaleString(undefined, {
                        maximumFractionDigits: 2,
                      })}
                    </strong>
                  </div>

                  <span className={`plan-status plan-status-${leg.status}`}>
                    {STATUS_LABEL[leg.status]}
                  </span>

                  {leg.status === "due" && (
                    <Button
                      size="sm"
                      disabled={!!busyCode}
                      onClick={() => payLeg(leg.code)}
                    >
                      {busyCode === leg.code ? (
                        <Spinner size="sm" />
                      ) : (
                        "Pay with Wish"
                      )}
                    </Button>
                  )}
                </div>
              ))}
            </div>

            {allPaid && (
              <div className="plan-done">All currencies are paid.</div>
            )}
          </>
        )}
      </Modal.Body>

      {canDiscard && (
        <Modal.Footer>
          <Button variant="outline-danger" onClick={() => onDiscard(batch.id)}>
            Discard plan
          </Button>
        </Modal.Footer>
      )}
    </Modal>
  );
}
