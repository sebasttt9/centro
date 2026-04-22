import { Pipe, PipeTransform } from '@angular/core';
import { HorasMensuales } from '../core/models/models';

@Pipe({
    name: 'metricasHorasAgente',
    standalone: false
})
export class MetricasHorasAgentePipe implements PipeTransform {
    transform(horas: HorasMensuales[], agenteId: number, anio: number, mes: number): number {
        if (!horas) return 0;
        return horas
            .filter(h => h.agente_id === agenteId && h.anio === anio && h.mes === mes)
            .reduce((acc, h) => acc + h.horas_extras + h.horas_suplementarias + h.horas_100 + h.horas_50 + h.horas_nocturnas + h.horas_25, 0);
    }
}
