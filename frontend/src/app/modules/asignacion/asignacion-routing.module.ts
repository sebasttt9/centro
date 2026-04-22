import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { AuthGuard } from '../../core/guards/auth.guard';

const routes: Routes = [
    { path: '', redirectTo: 'turnos', pathMatch: 'full' },
    {
        path: 'anual',
        canActivate: [AuthGuard],
        loadComponent: () => import('./asignacion-anual.component').then(m => m.AsignacionAnualComponent)
    },
    {
        path: ':modulo',
        canActivate: [AuthGuard],
        loadComponent: () => import('./asignacion.component').then(m => m.AsignacionComponent)
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class AsignacionRoutingModule { }
