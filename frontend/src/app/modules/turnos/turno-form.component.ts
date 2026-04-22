import { Component, Input, Output, EventEmitter } from '@angular/core';
import { Turno } from '../../core/models/models';
import { normalizeTurnoCode } from '../../shared/utils/turno-code-parser';

@Component({
    selector: 'app-turno-form',
    templateUrl: './turno-form.component.html',
    styleUrls: ['./turno-form.component.css'],
    standalone: false
})
export class TurnoFormComponent {
    @Input() turno: Partial<Turno> = {};
    @Output() save = new EventEmitter<Partial<Turno>>();
    @Output() cancelar = new EventEmitter<void>();

    onSubmit() {
        const turnoToSave = {
            ...this.turno,
            codigo: normalizeTurnoCode(this.turno.codigo),
        };
        delete turnoToSave.id;
        this.save.emit(turnoToSave);
    }

    cancelarForm() {
        this.cancelar.emit();
    }
}
