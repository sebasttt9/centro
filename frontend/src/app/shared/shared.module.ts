
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { CalendarComponent } from './components/calendar.component';
import { CalendarioAnualComponent } from './components/calendario-anual/calendario-anual.component';
import { MetricasHorasAgentePipe } from './metricas-horas-agente.pipe';
import { MetricasHorasAnualesAgentePipe } from './metricas-horas-anuales-agente.pipe';
import { ModalCalendarioAnualComponent } from './components/modal-calendario-anual/modal-calendario-anual.component';

@NgModule({
    declarations: [
        CalendarComponent,
        CalendarioAnualComponent,
        ModalCalendarioAnualComponent,
        MetricasHorasAgentePipe,
        MetricasHorasAnualesAgentePipe
    ],
    imports: [CommonModule],
    exports: [
        CalendarComponent,
        CalendarioAnualComponent,
        ModalCalendarioAnualComponent,
        MetricasHorasAgentePipe,
        MetricasHorasAnualesAgentePipe
    ]
})
export class SharedModule { }
