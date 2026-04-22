import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AsignacionRoutingModule } from './asignacion-routing.module';
import { SharedModule } from '../../shared/shared.module';

@NgModule({
    declarations: [],
    imports: [CommonModule, FormsModule, AsignacionRoutingModule, SharedModule],
    exports: []
})
export class AsignacionModule { }
