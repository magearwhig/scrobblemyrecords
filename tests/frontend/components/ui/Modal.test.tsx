import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import {
  Modal,
  ModalFooter,
  ModalSection,
} from '../../../../src/renderer/components/ui/Modal';

describe('Modal', () => {
  const mockOnClose = jest.fn();
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.clearAllMocks();
    user = userEvent.setup();
  });

  it('renders nothing when not open', () => {
    const { container } = render(
      <Modal isOpen={false} onClose={mockOnClose}>
        Content
      </Modal>
    );
    expect(container.querySelector('.modal-overlay')).not.toBeInTheDocument();
  });

  it('renders when open', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Modal Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Modal Content')).toBeInTheDocument();
  });

  it('renders with title', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} title='Test Title'>
        Content
      </Modal>
    );
    expect(screen.getByText('Test Title')).toBeInTheDocument();
  });

  it('renders close button by default', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    expect(screen.getByLabelText('Close modal')).toBeInTheDocument();
  });

  it('hides close button when showCloseButton is false', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} showCloseButton={false}>
        Content
      </Modal>
    );
    expect(screen.queryByLabelText('Close modal')).not.toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', async () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    await user.click(screen.getByLabelText('Close modal'));
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when overlay is clicked', async () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    const overlay = document.querySelector('.modal-overlay');
    await user.click(overlay!);
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('does not close when clicking inside modal', async () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    await user.click(screen.getByRole('dialog'));
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it('does not close on overlay click when closeOnOverlayClick is false', async () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} closeOnOverlayClick={false}>
        Content
      </Modal>
    );
    const overlay = document.querySelector('.modal-overlay');
    await user.click(overlay!);
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it('closes on Escape key press', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    // Keep fireEvent for keyDown on document - no direct userEvent equivalent
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('follows closeOnEscape changes while open (e.g. disabled while saving)', () => {
    const { rerender } = render(
      <Modal isOpen={true} onClose={mockOnClose} closeOnEscape={false}>
        <button>Inside</button>
      </Modal>
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).not.toHaveBeenCalled();

    rerender(
      <Modal isOpen={true} onClose={mockOnClose} closeOnEscape={true}>
        <button>Inside</button>
      </Modal>
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).toHaveBeenCalledTimes(1);
  });

  it('does not close on Escape when closeOnEscape is false', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} closeOnEscape={false}>
        Content
      </Modal>
    );
    // Keep fireEvent for keyDown on document - no direct userEvent equivalent
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(mockOnClose).not.toHaveBeenCalled();
  });

  it('renders different sizes', () => {
    const { rerender } = render(
      <Modal isOpen={true} onClose={mockOnClose} size='small'>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toHaveClass('modal--small');

    rerender(
      <Modal isOpen={true} onClose={mockOnClose} size='large'>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toHaveClass('modal--large');

    rerender(
      <Modal isOpen={true} onClose={mockOnClose} size='fullscreen'>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toHaveClass('modal--fullscreen');
  });

  it('shows loading state', () => {
    const { container } = render(
      <Modal isOpen={true} onClose={mockOnClose} loading>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toHaveClass('modal--loading');
    expect(
      container.querySelector('.modal-loading-overlay')
    ).toBeInTheDocument();
    expect(container.querySelector('.modal-spinner')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} className='custom-modal'>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).toHaveClass('custom-modal');
  });

  it('sets aria-labelledby when title is provided', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose} title='My Title'>
        Content
      </Modal>
    );
    const dialog = screen.getByRole('dialog');
    const id = dialog.getAttribute('aria-labelledby');
    expect(id).toBeTruthy();
    expect(document.getElementById(id as string)).toHaveTextContent('My Title');
    expect(dialog).toHaveAccessibleName('My Title');
  });

  it('gives each open dialog its own title, so a dialog opened over another is named right', () => {
    render(
      <>
        <Modal isOpen={true} onClose={mockOnClose} title='Outer'>
          Outer content
        </Modal>
        <Modal isOpen={true} onClose={mockOnClose} title='Inner'>
          Inner content
        </Modal>
      </>
    );
    const [outer, inner] = screen.getAllByRole('dialog', { hidden: true });
    expect(outer).toHaveAccessibleName('Outer');
    expect(inner).toHaveAccessibleName('Inner');
    expect(outer.getAttribute('aria-labelledby')).not.toBe(
      inner.getAttribute('aria-labelledby')
    );
  });

  it('does not set aria-labelledby when no title', () => {
    render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    expect(screen.getByRole('dialog')).not.toHaveAttribute('aria-labelledby');
  });

  it('prevents body scroll when open', () => {
    const { unmount } = render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    expect(document.body.style.overflow).toBe('hidden');

    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('keeps the page from scrolling until the last open dialog closes', () => {
    const Stack: React.FC<{ inner: boolean; outer: boolean }> = ({
      inner,
      outer,
    }) => (
      <>
        <Modal isOpen={outer} onClose={mockOnClose} title='Outer'>
          Outer content
        </Modal>
        <Modal isOpen={inner} onClose={mockOnClose} title='Inner'>
          Inner content
        </Modal>
      </>
    );
    const { rerender, unmount } = render(<Stack outer inner={false} />);
    expect(document.body.style.overflow).toBe('hidden');

    rerender(<Stack outer inner />);
    expect(document.body.style.overflow).toBe('hidden');

    // The dialog opened over the other one closes
    rerender(<Stack outer inner={false} />);
    expect(document.body.style.overflow).toBe('hidden');

    rerender(<Stack outer={false} inner={false} />);
    expect(document.body.style.overflow).toBe('');
    unmount();
    expect(document.body.style.overflow).toBe('');
  });

  it('removes event listener on unmount', () => {
    const removeEventListenerSpy = jest.spyOn(document, 'removeEventListener');
    const { unmount } = render(
      <Modal isOpen={true} onClose={mockOnClose}>
        Content
      </Modal>
    );
    unmount();
    expect(removeEventListenerSpy).toHaveBeenCalledWith(
      'keydown',
      expect.any(Function)
    );
    removeEventListenerSpy.mockRestore();
  });
});

describe('ModalFooter', () => {
  it('renders children', () => {
    render(
      <ModalFooter>
        <button>Save</button>
        <button>Cancel</button>
      </ModalFooter>
    );
    expect(screen.getByText('Save')).toBeInTheDocument();
    expect(screen.getByText('Cancel')).toBeInTheDocument();
  });

  it('applies modal-footer class', () => {
    const { container } = render(<ModalFooter>Content</ModalFooter>);
    expect(container.querySelector('.modal-footer')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(
      <ModalFooter className='custom-footer'>Content</ModalFooter>
    );
    expect(
      container.querySelector('.modal-footer.custom-footer')
    ).toBeInTheDocument();
  });
});

describe('ModalSection', () => {
  it('renders children', () => {
    render(<ModalSection>Section Content</ModalSection>);
    expect(screen.getByText('Section Content')).toBeInTheDocument();
  });

  it('renders with title', () => {
    render(<ModalSection title='Section Title'>Content</ModalSection>);
    expect(screen.getByText('Section Title')).toBeInTheDocument();
  });

  it('does not render title element when no title provided', () => {
    const { container } = render(<ModalSection>Content</ModalSection>);
    expect(
      container.querySelector('.modal-section-title')
    ).not.toBeInTheDocument();
  });

  it('applies modal-section class', () => {
    const { container } = render(<ModalSection>Content</ModalSection>);
    expect(container.querySelector('.modal-section')).toBeInTheDocument();
  });

  it('applies custom className', () => {
    const { container } = render(
      <ModalSection className='custom-section'>Content</ModalSection>
    );
    expect(
      container.querySelector('.modal-section.custom-section')
    ).toBeInTheDocument();
  });
});
