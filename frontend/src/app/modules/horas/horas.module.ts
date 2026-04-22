
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { HoraFormComponent } from './hora-form.component';
import { HorasComponent } from './horas.component';
import { HorasModalComponent } from './horas-modal.component';
import { HorasRoutingModule } from './horas-routing.module';
import { SharedModule } from '../../shared/shared.module';

@NgModule({
    declarations: [HorasComponent, HoraFormComponent, HorasModalComponent],
    imports: [CommonModule, FormsModule, HorasRoutingModule, SharedModule],
    exports: [HorasComponent, HoraFormComponent]
})
export class HorasModule { }
