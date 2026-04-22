import { Component, EventEmitter, Input, Output } from '@angular/core';
import { HorasMensuales } from '../../core/models/models';

@Component({
    selector: 'app-horas-modal',
    templateUrl: './horas-modal.component.html',
    styleUrls: ['./horas-modal.component.css'],
    standalone: false
})
export class HorasModalComponent {
    @Input() visible = false;
    @Input() title = '';
    @Input() hora: Partial<HorasMensuales> | null = null;
    @Input() isDelete = false;
    @Output() close = new EventEmitter<void>();
    @Output() save = new EventEmitter<Partial<HorasMensuales>>();
    @Output() confirmDelete = new EventEmitter<void>();

    onClose() {
        this.close.emit();
    }

    onSave(hora: Partial<HorasMensuales>) {
        this.save.emit(hora);
    }

    onConfirmDelete() {
        this.confirmDelete.emit();
    }
}
