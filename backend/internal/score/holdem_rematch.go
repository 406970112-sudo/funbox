package score

import "slices"

func (r *holdemRoom) invite(ids []int, now int64) error {
	if r.Phase != "handEnd" {
		return ErrInvalidState
	}
	if len(ids) > r.Limit-len(r.Seats) {
		return ErrInvalidInput
	}
	var invited []int
	for _, id := range r.Queue {
		if slices.Contains(ids, id) {
			invited = append(invited, id)
		}
	}
	if len(invited) != len(ids) {
		return ErrInvalidInput
	}
	r.Poll = &HoldemPoll{ID: r.Version + 1, Deadline: now + turnMS, Yes: []int{r.Seats[0]}, Invited: invited}
	r.Phase = "rematch"
	return nil
}

func (r *holdemRoom) tryNextHand(at int64) error {
	v := r.Poll
	if len(v.Yes) != len(r.Seats) {
		if at >= v.Deadline {
			for _, id := range slices.Clone(r.Seats) {
				if !slices.Contains(v.Yes, id) {
					r.drop(id, false)
				}
			}
			r.lobby()
		}
		return nil
	}
	if len(v.Accepted)+len(v.Declined) < len(v.Invited) && at < v.Deadline {
		return nil
	}
	// Invited is frozen in queue order, independent of response order.
	for _, id := range v.Invited {
		if slices.Contains(v.Accepted, id) {
			r.addSeat(id)
		}
	}
	return r.deal(at)
}

func (r *holdemRoom) respond(id int, c HoldemCommand, now int64) error {
	v := r.Poll
	if v == nil || c.PollID != v.ID {
		return ErrVersionConflict
	}
	switch c.Action {
	case "waitReply":
		if !slices.Contains(v.Invited, id) {
			return ErrForbidden
		}
		if slices.Contains(v.Accepted, id) || slices.Contains(v.Declined, id) {
			return ErrVersionConflict
		}
		if c.Yes {
			v.Accepted = append(v.Accepted, id)
		} else {
			v.Declined = append(v.Declined, id)
		}
	default:
		if slices.Contains(v.Yes, id) {
			return ErrVersionConflict
		}
		if !c.Yes || c.Action == "leave" {
			r.drop(id, false)
			r.lobby()
			return nil
		}
		v.Yes = append(v.Yes, id)
	}
	return r.tryNextHand(now)
}

func (r *holdemRoom) watch(id int, c HoldemCommand, now int64) error {
	m := r.People[id]
	// Only this watcher's prior queue writes invalidate their commands.
	// A different player joining the queue or betting does not.
	if (c.Action == "queue" || c.Action == "unqueue") && (c.Version < max(m.JoinedAtVersion, m.QueueVersion) || c.Version > r.Version) {
		return ErrVersionConflict
	}
	switch c.Action {
	case "waitReply":
		if err := r.respond(id, c, now); err != nil {
			return err
		}
		r.touch(now)
	case "queue":
		if r.Phase == "waiting" || r.Poll != nil || slices.Contains(r.Queue, id) {
			return ErrInvalidState
		}
		r.Queue = append(r.Queue, id)
		m.QueueVersion = r.Version + 1
	case "unqueue", "leave":
		if r.Poll != nil && slices.Contains(r.Poll.Invited, id) {
			return ErrInvalidState
		}
		if c.Action == "leave" {
			if c.Version != r.Version {
				return ErrVersionConflict
			}
			r.drop(id, false)
		} else {
			if !slices.Contains(r.Queue, id) {
				return ErrInvalidState
			}
			r.Queue = removeHoldemID(r.Queue, id)
			m.QueueVersion = r.Version + 1
		}
	default:
		return ErrForbidden
	}
	return nil
}
