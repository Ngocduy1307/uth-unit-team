package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class PayrollDeductionRequest {

    @Size(max = 36)
    private String payrollRecordId;

    @NotBlank(message = "deductionType is required")
    @Size(max = 32)
    private String deductionType;

    @Size(max = 500)
    private String description;

    @NotNull(message = "amount is required")
    @DecimalMin(value = "0.01", message = "amount must be greater than 0")
    private BigDecimal amount;

    @NotBlank(message = "payPeriod is required")
    @Pattern(regexp = "^\\d{4}-(0[1-9]|1[0-2])$", message = "payPeriod must match YYYY-MM")
    private String payPeriod;

    @Size(max = 128)
    private String idempotencyKey;

    private Long expectedDossierVersion;
}
