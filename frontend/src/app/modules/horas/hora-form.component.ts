import { Component, Input, Output, EventEmitter } from '@angular/core';
import { HorasMensuales } from '../../core/models/models';

@Component({
    selector: 'app-hora-form',
    templateUrl: './hora-form.component.html',
    styleUrls: ['./hora-form.component.css'],
    standalone: false
})
export class HoraFormComponent {
    @Input() hora: Partial<HorasMensuales> = {};
    @Output() save = new EventEmitter<Partial<HorasMensuales>>();

    onSubmit() {
        this.save.emit(this.hora);
    }
}
