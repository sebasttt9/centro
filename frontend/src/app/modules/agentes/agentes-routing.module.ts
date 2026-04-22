import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AgentesComponent } from './agentes.component';
import { AuthGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
    { path: '', component: AgentesComponent, canActivate: [AuthGuard] }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class AgentesRoutingModule { }
