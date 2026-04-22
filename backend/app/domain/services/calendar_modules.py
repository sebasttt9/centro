from typing import Iterable


CALENDAR_MODULES = {
    "turnos",
    "supervisores",
    "sobretiempos",
    "subsistencias",
    "vacaciones",
    "bitacora",
    "reclamos_en_linea",
    "servicios_en_linea",
}

DEFAULT_CALENDAR_MODULE = "turnos"
NON_SUPERVISOR_MODULES = [
    "turnos",
    "sobretiempos",
    "subsistencias",
    "vacaciones",
    "bitacora",
    "reclamos_en_linea",
    "servicios_en_linea",
]
# Base modules are special for locking/overlap rules (they don't lock out other modules).
# They are NOT necessarily enabled by default for an agente.
BASE_CALENDAR_MODULES = {"turnos", "vacaciones"}
COEXISTENT_CALENDAR_MODULE_GROUPS = [
    # Integridad operativa: no se permiten solapamientos entre módulos secundarios.
]


def normalize_calendar_module(value: str | None) -> str:
    if not value:
        return DEFAULT_CALENDAR_MODULE
    normalized = value.strip().lower().replace(" ", "_")
    if normalized not in CALENDAR_MODULES:
        raise ValueError("Módulo de calendario inválido")
    return normalized


def parse_enabled_modules(raw_value: str | None) -> list[str]:
    # Non-supervisor modules are always enabled by default.
    if not raw_value or not str(raw_value).strip():
        return list(NON_SUPERVISOR_MODULES)

    parsed: list[str] = []
    for part in raw_value.split(","):
        value = normalize_calendar_module(part)
        if value not in parsed:
            parsed.append(value)

    for module in NON_SUPERVISOR_MODULES:
        if module not in parsed:
            parsed.append(module)

    return parsed


def serialize_enabled_modules(values: Iterable[str] | None) -> str:
    if not values:
        return ",".join(NON_SUPERVISOR_MODULES)

    normalized: list[str] = []
    for value in values:
        item = normalize_calendar_module(value)
        if item not in normalized:
            normalized.append(item)

    for module in NON_SUPERVISOR_MODULES:
        if module not in normalized:
            normalized.append(module)

    return ",".join(normalized)


def modules_are_compatible(source_module: str, target_module: str) -> bool:
    source = normalize_calendar_module(source_module)
    target = normalize_calendar_module(target_module)
    if source == target:
        return True
    if source in BASE_CALENDAR_MODULES or target in BASE_CALENDAR_MODULES:
        return True
    for group in COEXISTENT_CALENDAR_MODULE_GROUPS:
        if source in group and target in group:
            return True
    return False
