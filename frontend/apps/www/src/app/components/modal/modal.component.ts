// Copyright (c) 2026 Interchouette-ITC
// SPDX-License-Identifier: BUSL-1.1

import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';
import { CommonModule } from '@angular/common';

/** ModalComponent — public API. */
@Component({
  selector: 'app-modal',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './modal.component.html',
  styleUrl: './modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class ModalComponent {
  readonly isOpen = input.required<boolean>();
  readonly title = input.required<string>();
  readonly titleId = input<string>('app-modal-title');
  readonly fullscreen = input<boolean>(false);
  readonly dialogSize = input<'default' | 'large'>('default');
  readonly dismissible = input<boolean>(true);
  readonly closed = output<void>();

  /** True when the active pointer pressed on the dismiss overlay (not dialog content). */
  private overlayPointerDown = false;

  /** Handles escape. */
  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.isOpen() && this.dismissible()) {
      this.emitClose();
    }
  }

  /**
   * Records whether dismiss should arm: press must start on the overlay surface
   * itself (not inside `.modal-dialog`).
   */
  onOverlayPointerDown(event: PointerEvent): void {
    this.overlayPointerDown = event.target === event.currentTarget;
  }

  /**
   * Dismisses only when both press and release hit the overlay surface.
   * Avoids closing after a press that began inside the dialog (e.g. text select
   * or drag that ends outside).
   */
  onOverlayPointerUp(event: PointerEvent): void {
    if (
      this.dismissible() &&
      this.overlayPointerDown &&
      event.target === event.currentTarget
    ) {
      this.emitClose();
    }
    this.overlayPointerDown = false;
  }

  /** Clears a pending overlay dismiss when the pointer is cancelled. */
  onOverlayPointerCancel(): void {
    this.overlayPointerDown = false;
  }

  /** Handles close button / keyboard dismiss on the backdrop control. */
  onCloseButton(): void {
    if (this.dismissible()) {
      this.emitClose();
    }
  }

  private emitClose(): void {
    this.closed.emit();
  }
}
