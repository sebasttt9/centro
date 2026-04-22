import { Component, Input, Output, EventEmitter } from '@angular/core';
import { Agente } from '../../core/models/models';

@Component({
    selector: 'app-agente-form',
    templateUrl: './agente-form.component.html',
    styleUrls: ['./agente-form.component.css'],
    standalone: false
})
export class AgenteFormComponent {
    @Input() agente: Partial<Agente> = {};
    @Output() save = new EventEmitter<Partial<Agente>>();

    onSubmit() {
        this.save.emit(this.agente);
    }
}
