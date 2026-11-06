"use client";

import Modal from "@/app/wrenque/components/modal";
import PlayerForm from "@/app/wrenque/components/player-form";
import { useWrenQue } from "@/app/wrenque/hooks/use-wrenque";
import {
  duplicateNameError,
  type Player,
  type SkillLevel,
} from "@/app/wrenque/lib/store";

export default function EditPlayerModal({
  player,
  onClose,
}: {
  player: Player;
  onClose: () => void;
}) {
  const { state, updatePlayer, isPlayerNameTaken } = useWrenQue();

  function handleSave(name: string, skillLevel: SkillLevel) {
    /* The form already blocks duplicates; this is the store-level backstop. */
    const result = updatePlayer(player.id, { name, skillLevel });
    if (!result.ok) return;
    onClose();
  }

  return (
    <Modal title={`Edit ${player.name}`} onClose={onClose}>
      <PlayerForm
        initialName={player.name}
        initialSkill={player.skillLevel}
        submitLabel="Save changes"
        onCancel={onClose}
        onSubmit={handleSave}
        /* Keeping the same name is allowed; taking another player's is not. */
        validateName={(name) =>
          isPlayerNameTaken(state, name, player.id)
            ? duplicateNameError(name)
            : null
        }
      />
    </Modal>
  );
}