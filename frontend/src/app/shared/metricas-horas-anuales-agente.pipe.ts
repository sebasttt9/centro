import { Pipe, PipeTransform } from '@angular/core';
import { AcumuladoAnual } from '../core/models/models';

@Pipe({
    name: 'metricasHorasAnualesAgente',
    standalone: false
})
export class MetricasHorasAnualesAgentePipe implements PipeTransform {
    transform(acumulados: AcumuladoAnual[], agenteId: number, anio: number): number {
        if (!acumulados) return 0;
        const ac = acumulados.find(a => a.agente_id === agenteId && a.anio === anio);
        if (!ac) return 0;
        return ac.total_horas_extras + ac.total_horas_suplementarias + ac.total_horas_100 + ac.total_horas_50 + ac.total_horas_nocturnas + ac.total_horas_25;
    }
}
