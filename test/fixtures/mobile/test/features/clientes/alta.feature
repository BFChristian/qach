@clientes @ABC-101
Feature: Alta de cliente

  Background:
    Given que la app está abierta

  @smoke @ABC-1001
  Scenario: Alta exitosa con datos válidos
    When completo el formulario de alta con "Ana" y "Pérez"
    Then veo el mensaje "Cliente creado"

  @ABC-1002
  Scenario Outline: Alta con plazo de <plazo> días
    When elijo un plazo de <plazo> días
    Then veo el resumen del plazo

    Examples:
      | plazo | usuario |
      | 30    | U-0001  |
      | 60    | U-0002  |
      | 90    | U-0003  |
