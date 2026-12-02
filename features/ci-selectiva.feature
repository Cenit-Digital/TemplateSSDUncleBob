Feature: CI conservadora por alcance del PR
  Como responsable del repositorio quiero ejecutar las pruebas afectadas en un PR cubierto y conservar la suite completa en main.

  Scenario: Un PR cubierto conserva humo y todas las familias afectadas
    Given un mapa válido con humo fijo y familias explícitas
    When el diff verificable del PR solo contiene rutas de esas familias
    Then el selector devuelve el humo y los tests afectados sin duplicados

  Scenario: La selección falla hacia la suite completa
    When cambia una ruta sensible o desconocida, se mueve un archivo fuera de cobertura, falta la base o el mapa es inválido
    Then el selector devuelve el modo completo

  Scenario: main y nocturno ejecutan la batería completa
    When el evento es push, schedule o workflow_dispatch
    Then el selector devuelve el modo completo aunque las rutas estén cubiertas

  Scenario: Una incidencia por workflow sin duplicados ni resultados antiguos
    Given un fallo de main o de su ejecución nocturna
    When se reintenta la notificación
    Then se conserva una sola incidencia y su enlace al run
    And una recuperación la cierra y un resultado anterior no la reabre

  Scenario: Un aviso retrasado tras un reintento
    Given un intento fallido y un segundo intento correcto de la misma ejecución
    When llega el aviso del primer intento después del segundo
    Then el reportero descarta el aviso sin crear ni reabrir una incidencia

  Scenario: Un proyecto generado verifica sus objetivos desde su primer commit
    Given un proyecto de un solo commit con instalación, lint, test, build y dos objetivos de mutación
    When se ejecuta la CI completa
    Then el arnés ejecuta todos sus comandos y comprueba cada objetivo con el umbral del proyecto

  Scenario: Un proyecto opta por su ejecutor de afectados
    Given un mapa explícito con un ejecutor por argv y pruebas de producto de otro stack
    When el diff del PR solo contiene rutas cubiertas
    Then ejecuta humo y pruebas afectadas sin interpretar sus rutas en un shell
    And sin ejecutor válido ejecuta la batería completa

  Scenario: La batería completa respeta layouts de producto propios
    Given un proyecto cuyas pruebas no viven bajo src ni tests
    When la selección exige modo completo
    Then ejecuta commands.test y todos los objetivos de mutación configurados

  Scenario: El check de Motor permanece en un PR de producto
    When el PR está cubierto y sus pruebas afectadas no incluyen el motor
    Then el job de Motor termina correctamente sin repetir la suite del motor
    And main y rutas sensibles conservan la suite completa

  Scenario: El proyecto nuevo hereda el aviso de diseño
    Given un repositorio creado a partir de la plantilla
    When termina su workflow de diseño en main
    Then el observador remite el resultado al reportero compartido
    And el proyecto conserva sus propias suscripciones al actualizar el arnés
