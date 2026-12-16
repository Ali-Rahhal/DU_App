// components/common/AppIconNotice.tsx
import { useEffect, useState } from "react";
import { Modal, Button } from "react-bootstrap";
import {
  isInstalledApp,
  iconNeedsReinstall,
  confirmIconVersion,
} from "@/utils/appIcon";

export default function AppIconNotice() {
  const [show, setShow] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (!isInstalledApp()) return;
    if (sessionStorage.getItem("appIconNoticeDismissed")) return;
    if (!iconNeedsReinstall()) return;

    setIsIOS(/iPhone|iPad|iPod/.test(navigator.userAgent));
    setShow(true);
  }, []);

  const later = () => {
    sessionStorage.setItem("appIconNoticeDismissed", "1");
    setShow(false);
  };

  const done = () => {
    confirmIconVersion();
    setShow(false);
  };

  const steps = isIOS
    ? [
        { icon: "ti-trash", text: "Hold the app icon and tap Remove App" },
        {
          icon: "ti-plus",
          text: "Open in Safari, tap Share, then Add to Home Screen",
        },
      ]
    : [
        { icon: "ti-trash", text: "Hold the app icon and tap Uninstall" },
        {
          icon: "ti-plus",
          text: "Open in Chrome, tap the menu, then Install app",
        },
      ];

  return (
    <Modal show={show} onHide={later} centered className="app-icon-modal">
      <Modal.Body>
        <div className="app-icon-hero">
          <div className="app-icon-badge">
            <i className="ti-image" />
          </div>
          <h5>New app icon</h5>
          <p>Add the app again to see it on your home screen.</p>
        </div>

        <ol className="app-icon-steps">
          {steps.map((s, i) => (
            <li key={i}>
              <span className="app-icon-step-num">{i + 1}</span>
              <span className="app-icon-step-text">{s.text}</span>
            </li>
          ))}
        </ol>

        <p className="app-icon-note">Your account and data are not affected.</p>
      </Modal.Body>

      <Modal.Footer>
        <Button variant="outline-secondary" onClick={later}>
          Later
        </Button>
        <Button onClick={done}>I've reinstalled</Button>
      </Modal.Footer>
    </Modal>
  );
}
