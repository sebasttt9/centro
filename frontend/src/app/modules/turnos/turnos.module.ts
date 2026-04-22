import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { TurnoFormComponent } from './turno-form.component';
import { TurnosComponent } from './turnos.component';
import { FormsModule } from '@angular/forms';
import { TurnosRoutingModule } from './turnos-routing.module';

@NgModule({
    declarations: [TurnosComponent, TurnoFormComponent],
    imports: [CommonModule, FormsModule, TurnosRoutingModule],
    exports: [TurnosComponent, TurnoFormComponent]
})
export class TurnosModule { }
