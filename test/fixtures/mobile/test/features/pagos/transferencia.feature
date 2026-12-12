@pagos @ABC-102
Feature: Transferencia entre cuentas

  @smoke @ABC-1101
  Scenario: Transferencia exitosa
    Given que la app está abierta
    When transfiero 100 a la cuenta "Ahorro"
    Then veo el comprobante
