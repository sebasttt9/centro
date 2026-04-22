import { Component, Input, Output, EventEmitter } from '@angular/core';
import { HorasMensuales, Turno, Motivo, Agente } from '../../../core/models/models';

@Component({
    selector: 'app-modal-calendario-anual',
    templateUrl: './modal-calendario-anual.component.html',
    styleUrls: ['./modal-calendario-anual.component.css'],
    standalone: false
})
export class ModalCalendarioAnualComponent {
    @Input() visible = false;
    @Input() agente: Agente | null = null;
    @Input() horas: HorasMensuales[] = [];
    @Input() turnos: Turno[] = [];
    @Input() motivos: Motivo[] = [];
    @Input() anio: number = new Date().getFullYear();
    @Input() totalHoras = 0;
    @Input() totalVacaciones = 0;
    @Input() totalCambiosTurno = 0;
    @Output() close = new EventEmitter<void>();

    formatHours(value: number): string {
        const totalSecondsRaw = Math.round((value || 0) * 3600);
        const sign = totalSecondsRaw < 0 ? '-' : '';
        const totalSeconds = Math.abs(totalSecondsRaw);
        const hh = Math.floor(totalSeconds / 3600);
        const mm = Math.floor((totalSeconds % 3600) / 60);
        const ss = totalSeconds % 60;
        return `${sign}${hh.toString().padStart(2, '0')}:${mm.toString().padStart(2, '0')}:${ss.toString().padStart(2, '0')}`;
    }

    onClose() {
        this.close.emit();
    }
}
