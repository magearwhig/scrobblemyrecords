import FocusTrap from 'focus-trap-react';
import React, { useEffect, useId, useRef } from 'react';

import './Modal.css';

export type ModalSize = 'small' | 'medium' | 'large' | 'fullscreen';

export interface ModalProps {
  /**
   * Whether the modal is open.
   */
  isOpen: boolean;
  /**
   * Callback when the modal should close.
   */
  onClose: () => void;
  /**
   * Modal title displayed in the header.
   */
  title?: string;
  /**
   * Size variant of the modal.
   */
  size?: ModalSize;
  /**
   * Whether to show a loading state.
   */
  loading?: boolean;
  /**
   * Whether to close when clicking the overlay.
   */
  closeOnOverlayClick?: boolean;
  /**
   * Whether to close when pressing Escape.
   */
  closeOnEscape?: boolean;
  /**
   * Whether to show the close button.
   */
  showCloseButton?: boolean;
  /**
   * Additional class name for the modal.
   */
  className?: string;
  /**
   * Footer content rendered outside modal-body (sticky at bottom).
   */
  footer?: React.ReactNode;
  /**
   * Modal content.
   */
  children: React.ReactNode;
}

/**
 * Open modals keeping the page from scrolling. A dialog can open over another
 * (e.g. Link artists over an album's dialog), so the page scrolls again only
 * when the last one closes.
 */
let openModals = 0;

const lockScroll = () => {
  openModals += 1;
  document.body.style.overflow = 'hidden';
};

const unlockScroll = () => {
  openModals = Math.max(0, openModals - 1);
  if (openModals === 0) document.body.style.overflow = '';
};

/**
 * A reusable modal component with consistent styling and behavior.
 */
export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  size = 'medium',
  loading = false,
  closeOnOverlayClick = true,
  closeOnEscape = true,
  showCloseButton = true,
  className = '',
  footer,
  children,
}) => {
  // The focus trap keeps the options it was created with; read the latest
  // values through refs so a modal can, e.g., ignore Escape while saving
  const closeOnEscapeRef = useRef(closeOnEscape);
  const onCloseRef = useRef(onClose);
  closeOnEscapeRef.current = closeOnEscape;
  onCloseRef.current = onClose;

  // Each dialog names itself, even when one is open over another
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return undefined;
    lockScroll();
    return unlockScroll;
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  const handleOverlayClick = (e: React.MouseEvent) => {
    if (closeOnOverlayClick && e.target === e.currentTarget) {
      onClose();
    }
  };

  const modalClassNames = [
    'modal',
    `modal--${size}`,
    loading && 'modal--loading',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <FocusTrap
      focusTrapOptions={{
        escapeDeactivates: () => closeOnEscapeRef.current,
        onDeactivate: () => onCloseRef.current(),
        allowOutsideClick: true,
        tabbableOptions: { displayCheck: 'none' },
        fallbackFocus: '[role="dialog"]',
      }}
    >
      <div className='modal-overlay' onClick={handleOverlayClick}>
        <div
          className={modalClassNames}
          onClick={e => e.stopPropagation()}
          role='dialog'
          aria-modal='true'
          aria-labelledby={title ? titleId : undefined}
          tabIndex={-1}
        >
          {(title || showCloseButton) && (
            <div className='modal-header'>
              {title && (
                <h2 id={titleId} className='modal-title'>
                  {title}
                </h2>
              )}
              {showCloseButton && (
                <button
                  className='modal-close'
                  onClick={onClose}
                  aria-label='Close modal'
                >
                  &times;
                </button>
              )}
            </div>
          )}
          <div className='modal-body'>{children}</div>
          {footer && <div className='modal-footer'>{footer}</div>}
          {loading && (
            <div className='modal-loading-overlay'>
              <div className='modal-spinner' />
            </div>
          )}
        </div>
      </div>
    </FocusTrap>
  );
};

/**
 * Modal footer component for action buttons.
 */
export interface ModalFooterProps {
  /**
   * Additional class name.
   */
  className?: string;
  /**
   * Footer content (usually buttons).
   */
  children: React.ReactNode;
}

export const ModalFooter: React.FC<ModalFooterProps> = ({
  className = '',
  children,
}) => {
  return <div className={`modal-footer ${className}`}>{children}</div>;
};

/**
 * Modal content section component.
 */
export interface ModalSectionProps {
  /**
   * Section title.
   */
  title?: string;
  /**
   * Additional class name.
   */
  className?: string;
  /**
   * Section content.
   */
  children: React.ReactNode;
}

export const ModalSection: React.FC<ModalSectionProps> = ({
  title,
  className = '',
  children,
}) => {
  return (
    <div className={`modal-section ${className}`}>
      {title && <h3 className='modal-section-title'>{title}</h3>}
      {children}
    </div>
  );
};

export default Modal;
