
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AgenteFormComponent } from './agente-form.component';
import { AgentesComponent } from './agentes.component';
import { AgentesRoutingModule } from './agentes-routing.module';

@NgModule({
    declarations: [AgentesComponent, AgenteFormComponent],
    imports: [CommonModule, FormsModule, AgentesRoutingModule],
    exports: [AgentesComponent, AgenteFormComponent,]
})
export class AgentesModule { }
