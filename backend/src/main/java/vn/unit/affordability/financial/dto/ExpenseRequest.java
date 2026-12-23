package vn.unit.affordability.financial.dto;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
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
public class ExpenseRequest {

    @NotBlank(message = "category is required")
    @Size(max = 64)
    private String category;

    @Size(max = 500)
    private String description;

    @NotNull(message = "amount is required")
    @DecimalMin(value = "0.01", message = "amount must be greater than 0")
    private BigDecimal amount;

    @Size(max = 24)
    private String frequency;

    @Size(max = 32)
    private String source;

    private Boolean isRecurring;

    @Size(max = 128)
    private String idempotencyKey;

    private Long expectedDossierVersion;

    @NotBlank(message = "reason is required")
    @Size(max = 500)
    private String reason;
}
