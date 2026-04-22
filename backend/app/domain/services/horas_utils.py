from app.domain.models.turno import Turno


SOBRETIEMPO_AUTOMATICO_HORAS = {
    "T": 7.5,
    "N": 3.5,
}


def parse_horas_turno(turno: Turno | None) -> float:
    if not turno:
        return 0.0

    valor_hora = (turno.hora or "").strip()
    if valor_hora:
        valor_normalizado = valor_hora.replace(",", ".")
        try:
            return float(valor_normalizado)
        except Exception:
            pass

        if ":" in valor_hora:
            partes = valor_hora.split(":")
            try:
                horas = int(partes[0]) if len(partes) > 0 else 0
                minutos = int(partes[1]) if len(partes) > 1 else 0
                segundos = int(partes[2]) if len(partes) > 2 else 0
                return horas + (minutos / 60) + (segundos / 3600)
            except Exception:
                pass

    if turno.hora_inicio and turno.hora_fin:
        inicio = (turno.hora_inicio.hour * 60) + turno.hora_inicio.minute
        fin = (turno.hora_fin.hour * 60) + turno.hora_fin.minute
        diff = fin - inicio
        if diff < 0:
            diff += 24 * 60
        return diff / 60

    return 0.0


def calcular_bloque_horas_por_turno(turno: Turno | None) -> dict:
    horas = {
        "horas_extras": 0,
        "horas_suplementarias": 0,
        "horas_100": 0,
        "horas_50": 0,
        "horas_nocturnas": 0,
        "horas_25": 0,
    }

    if not turno:
        return horas

    horas_valor = parse_horas_turno(turno)

    codigo = turno.codigo.upper() if turno.codigo else ""
    nombre = (turno.nombre or "").lower()

    if codigo in ["V", "ST"] or "vacacion" in nombre or "sin turno" in nombre:
        return horas
    if codigo == "F" or "feriado" in nombre:
        horas["horas_100"] = horas_valor
    elif codigo == "T" or "tarde" in nombre:
        horas_tarde = float(SOBRETIEMPO_AUTOMATICO_HORAS["T"])
        horas["horas_suplementarias"] = horas_tarde
        horas["horas_50"] = horas_tarde
    elif codigo == "N" or "nocturno" in nombre:
        horas_noche = float(SOBRETIEMPO_AUTOMATICO_HORAS["N"])
        horas["horas_nocturnas"] = horas_noche
        horas["horas_25"] = horas_noche
    elif codigo == "S" or "suplementaria" in nombre:
        horas["horas_suplementarias"] = horas_valor
        horas["horas_25"] = horas_valor
    elif codigo == "O" or "ordinario" in nombre:
        horas["horas_extras"] = horas_valor
    else:
        horas["horas_extras"] = horas_valor

    return horas
