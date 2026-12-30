package vn.unit.affordability.dossier.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CheckerDecisionPayload {

    @NotBlank(message = "decision is required")
    @Pattern(regexp = "^(APPROVED|REJECTED)$", message = "decision must be APPROVED or REJECTED")
    private String decision;

    @Size(max = 1000)
    private String comment;

    private Long expectedVersion;
}
